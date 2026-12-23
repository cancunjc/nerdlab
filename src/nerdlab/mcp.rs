//! `nerdlab mcp`: an MCP server on stdin/stdout, so Claude or another AI can
//! drive the NerdLab window. It talks to the open window over the socket
//! `nerdlab do` uses (src/control.rs), so it can do whatever that can, and
//! reads and types into terminals through `hc` (NerdLab's own core session).

use base64::Engine;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::time::{Duration, Instant};
#[cfg(unix)]
use std::os::unix::net::UnixStream;
#[cfg(windows)]
use uds_windows::UnixStream;

/// The window manual (`nerdlab --skill`), handed to the client as the server's instructions.
const MANUAL: &str = include_str!("../SKILL.md");

/// Said before the manual: clients may cut long instructions short.
const INTRO: &str = "\
NerdLab is the person's desktop window: spaces > tabs > panes with terminals, most of them running agents. \
These tools drive the window that is open; nothing here needs a shell.

- Look first: nerdlab_ls (spaces, tabs, terminals and their ids), nerdlab_status, nerdlab_screenshot.
- Terminals: nerdlab_read reads one; nerdlab_send types into one and presses Enter.
- Everything else: nerdlab_do with a command from nerdlab_commands. That list also has what the mods offer: \
the timeline of a Claude conversation, the agent map, Agent Combat (one task, several agents), recent spaces, \
sleep, usage, automations, git and svn. They open on what has the focus: focus it first (agent.focus, space.select).
- Closed spaces: nerdlab_recent_spaces lists them; nerdlab.restore_space with an id brings one back with its Claude conversations.
- New spaces and tabs, Agent Combat, forks and restored spaces start programs that may spend the person's usage: only when asked. \
Never close or kill what you didn't open.

The manual of the same commands from a shell (`nerdlab do <command>` is nerdlab_do) follows.

";

/// Answers one JSON-RPC message per line until stdin closes.
pub fn serve() -> i32 {
    let mut out = std::io::stdout().lock();
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let Some(reply) = answer(&line) else { continue };
        if writeln!(out, "{reply}").and_then(|()| out.flush()).is_err() {
            break;
        }
    }
    0
}

fn answer(line: &str) -> Option<Value> {
    let Ok(message) = serde_json::from_str::<Value>(line) else {
        return Some(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "parse error" } }));
    };
    // Notifications (no id) get no answer.
    let id = message.get("id")?.clone();
    let params = message.get("params").cloned().unwrap_or(Value::Null);
    let result = match message.get("method").and_then(Value::as_str).unwrap_or("") {
        "initialize" => Ok(json!({
            "protocolVersion": params.get("protocolVersion").and_then(Value::as_str).unwrap_or("2025-06-18"),
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "nerdlab", "version": super::VERSION },
            "instructions": format!("{INTRO}{MANUAL}"),
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tools() })),
        "tools/call" => Ok(call(
            params.get("name").and_then(Value::as_str).unwrap_or(""),
            params.get("arguments").cloned().unwrap_or_else(|| json!({})),
        )),
        method => Err(json!({ "code": -32601, "message": format!("unknown method {method}") })),
    };
    Some(match result {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err(error) => json!({ "jsonrpc": "2.0", "id": id, "error": error }),
    })
}

fn tools() -> Value {
    let none = json!({ "type": "object", "properties": {} });
    json!([
        {
            "name": "nerdlab_commands",
            "description": "Every command nerdlab_do takes, with its arguments and what it does. The ones with `mod` come from a mod (timeline, agent map, Agent Combat, recent spaces, sleep, usage, git...): pass `with` as the arguments. `<mod>.<command>` ones need that mod in the shown layout.",
            "inputSchema": none,
        },
        {
            "name": "nerdlab_do",
            "description": "Run one NerdLab window command, like `nerdlab do`: spaces, tabs, panes, terminals, layout, overlays, mods, settings. nerdlab_commands lists them all.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "command": { "type": "string", "description": "The command, such as space.new, pane.split or layout.toggle" },
                    "args": { "type": "object", "description": "The command's arguments, as nerdlab_commands describes them" },
                },
                "required": ["command"],
            },
        },
        {
            "name": "nerdlab_ls",
            "description": "The spaces, their tabs and terminals, with ids and which are shown.",
            "inputSchema": none,
        },
        {
            "name": "nerdlab_recent_spaces",
            "description": "The closed spaces NerdLab can bring back, the last one first: id, name, folder, tabs and how many Claude Code conversations come back with it. nerdlab_do nerdlab.restore_space with its id reopens one.",
            "inputSchema": none,
        },
        {
            "name": "nerdlab_status",
            "description": "The window's current layout, focus, overlays, zoom and file or mod errors.",
            "inputSchema": none,
        },
        {
            "name": "nerdlab_screenshot",
            "description": "A picture of the NerdLab window as it looks now.",
            "inputSchema": none,
        },
        {
            "name": "nerdlab_read",
            "description": "Read a terminal's screen and the history above it, as text (hc read). Terminal ids (t7) come from nerdlab_ls.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "terminal": { "type": "string", "description": "The terminal: t7, its name, or machine/t7" },
                    "lines": { "type": "integer", "description": "Lines of history above the screen (default 100, at most 2000)" },
                },
                "required": ["terminal"],
            },
        },
        {
            "name": "nerdlab_send",
            "description": "Type text into a terminal and press Enter (hc send): a prompt for an agent, or a command for a shell. It waits for a person's unfinished draft and never answers an agent's dialog.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "terminal": { "type": "string", "description": "The terminal: t7, its name, or machine/t7" },
                    "text": { "type": "string", "description": "What to type before Enter" },
                    "only_if_idle": { "type": "boolean", "description": "Only type if the agent there is idle (default false)" },
                },
                "required": ["terminal", "text"],
            },
        },
        {
            "name": "nerdlab_open_folder",
            "description": "Make a space in a folder on this computer and show it, opening NerdLab first if it is closed.",
            "inputSchema": {
                "type": "object",
                "properties": { "folder": { "type": "string", "description": "An existing folder" } },
                "required": ["folder"],
            },
        },
    ])
}

fn call(name: &str, args: Value) -> Value {
    let reply = match name {
        "nerdlab_commands" => Ok(crate::commands::listing()),
        "nerdlab_do" => match args.get("command").and_then(Value::as_str) {
            Some(command) => request(&json!({ "do": command, "args": args.get("args").cloned().unwrap_or(Value::Null) })),
            None => Err("command is required".into()),
        },
        "nerdlab_ls" => request(&json!({ "ls": true })),
        "nerdlab_recent_spaces" => Ok(super::recent::closed(&super::recent::History::parse(
            &std::fs::read_to_string(crate::mods::app_dir().join(super::recent::FILE)).unwrap_or_default(),
        ))),
        "nerdlab_status" => request(&json!({ "status": true })),
        "nerdlab_screenshot" => return screenshot(),
        "nerdlab_open_folder" => open_folder(&args),
        "nerdlab_read" | "nerdlab_send" => return terminal_tool(name, &args),
        _ => Err(format!("unknown tool {name}")),
    };
    match reply {
        Ok(value) => text(&serde_json::to_string_pretty(&value).unwrap_or_default(), value.get("error").is_some()),
        Err(error) => text(&error, true),
    }
}

fn text(text: &str, error: bool) -> Value {
    json!({ "content": [{ "type": "text", "text": text }], "isError": error })
}

/// One request to the open window, one JSON line each way.
fn request(command: &Value) -> Result<Value, String> {
    let socket = crate::mods::app_dir().join("nerdlab.sock");
    let mut stream = UnixStream::connect(&socket).map_err(|_| "NerdLab is not open (nerdlab_open_folder opens it)".to_string())?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(35)));
    let mut line = String::new();
    if stream.write_all(format!("{command}\n").as_bytes()).is_err() || BufReader::new(&stream).read_line(&mut line).is_err() {
        return Err("the window hung up".into());
    }
    serde_json::from_str(&line).map_err(|e| format!("the window answered something unreadable: {e}"))
}

fn screenshot() -> Value {
    let path = std::env::temp_dir().join(format!("nerdlab-mcp-{}.png", std::process::id()));
    let reply = match request(&json!({ "shot": path })) {
        Ok(reply) => reply,
        Err(error) => return text(&error, true),
    };
    if let Some(error) = reply.get("error") {
        return text(error.as_str().unwrap_or("screenshot failed"), true);
    }
    let file = reply.get("path").and_then(Value::as_str).map(PathBuf::from).unwrap_or(path);
    let bytes = std::fs::read(&file);
    let _ = std::fs::remove_file(&file);
    match bytes {
        Ok(bytes) => json!({ "content": [{
            "type": "image",
            "data": base64::engine::general_purpose::STANDARD.encode(bytes),
            "mimeType": "image/png",
        }] }),
        Err(error) => text(&format!("cannot read the screenshot: {error}"), true),
    }
}

/// `nerdlab_read` and `nerdlab_send`, through `hc`: its answer as text.
fn terminal_tool(name: &str, args: &Value) -> Value {
    let Some(terminal) = args.get("terminal").and_then(Value::as_str).filter(|t| !t.trim().is_empty()) else {
        return text("terminal is required (an id like t7 from nerdlab_ls)", true);
    };
    let mut hc = crate::core_bin::command();
    if name == "nerdlab_read" {
        let lines = args.get("lines").and_then(Value::as_u64).unwrap_or(100).min(2000);
        hc.args(["read", terminal, "--lines", &lines.to_string()]);
    } else {
        let Some(typed) = args.get("text").and_then(Value::as_str) else {
            return text("text is required", true);
        };
        hc.arg("send");
        if args.get("only_if_idle").and_then(Value::as_bool) == Some(true) {
            hc.args(["--if", "idle"]);
        }
        hc.args([terminal, typed]);
    }
    match hc.stdin(std::process::Stdio::null()).output() {
        Ok(out) if out.status.success() => {
            let said = String::from_utf8_lossy(&out.stdout).trim_end().to_owned();
            text(if said.is_empty() && name == "nerdlab_send" { "sent" } else { said.as_str() }, false)
        }
        Ok(out) => text(String::from_utf8_lossy(&out.stderr).trim(), true),
        Err(e) => text(&format!("cannot run hc: {e}"), true),
    }
}

fn open_folder(args: &Value) -> Result<Value, String> {
    let folder = args
        .get("folder")
        .and_then(Value::as_str)
        .and_then(super::open::folder)
        .ok_or("folder must be an existing folder on this computer")?;
    let started = super::open::ensure_open()?;
    let command = json!({ "do": "space.new", "args": { "folder": folder } });
    // A window that just opened listens before it reaches the core.
    let deadline = Instant::now() + Duration::from_secs(if started { 30 } else { 0 });
    loop {
        let reply = request(&command)?;
        if reply.get("error").is_none() || Instant::now() >= deadline {
            return Ok(reply);
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(line: &str) -> Value {
        answer(line).expect("a request gets an answer")
    }

    #[test]
    fn speaks_mcp() {
        let init = ask(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}"#);
        assert_eq!(init["result"]["protocolVersion"], "2025-06-18");
        assert_eq!(init["result"]["serverInfo"]["name"], "nerdlab");
        let said = init["result"]["instructions"].as_str().unwrap();
        for tool in tools().as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).filter(|t| *t != "nerdlab_open_folder") {
            assert!(said[..INTRO.len()].contains(tool), "the introduction doesn't name {tool}");
        }
        assert!(answer(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).is_none());
        let list = ask(r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#);
        let names: Vec<_> = list["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["nerdlab_commands", "nerdlab_do", "nerdlab_ls", "nerdlab_recent_spaces", "nerdlab_status", "nerdlab_screenshot", "nerdlab_read", "nerdlab_send", "nerdlab_open_folder"]);
        assert_eq!(init["result"]["serverInfo"]["version"], crate::nerdlab::VERSION);
        assert_eq!(ask(r#"{"jsonrpc":"2.0","id":3,"method":"nope"}"#)["error"]["code"], -32601);
        assert_eq!(ask("not json")["error"]["code"], -32700);
    }

    #[test]
    fn lists_commands_and_checks_arguments() {
        let commands = ask(r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"nerdlab_commands"}}"#);
        assert_eq!(commands["result"]["isError"], false);
        for name in ["space.new", "nerdlab.reopen", "nerdlab.restore_space"] {
            assert!(commands["result"]["content"][0]["text"].as_str().unwrap().contains(name), "{name}");
        }
        let missing = ask(r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"nerdlab_do","arguments":{}}}"#);
        assert_eq!(missing["result"]["isError"], true);
        let folder = ask(r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"nerdlab_open_folder","arguments":{"folder":"no/such/folder/anywhere"}}}"#);
        assert_eq!(folder["result"]["isError"], true);
        // No terminal, or nothing to type: refused before hc runs.
        let read = ask(r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"nerdlab_read","arguments":{}}}"#);
        assert_eq!(read["result"]["isError"], true);
        let send = ask(r#"{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"nerdlab_send","arguments":{"terminal":"t1"}}}"#);
        assert_eq!(send["result"]["isError"], true);
    }
}
