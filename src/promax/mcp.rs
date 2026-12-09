//! `herdrpromax mcp`: an MCP server on stdin/stdout, so Claude or another AI can
//! drive the HerdrProMax window. It talks to the open window over the socket
//! `herdr-app do` uses (src/control.rs), so it can do whatever that can.

use base64::Engine;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::time::{Duration, Instant};
#[cfg(unix)]
use std::os::unix::net::UnixStream;
#[cfg(windows)]
use uds_windows::UnixStream;

/// The window manual (`herdr-app --skill`), handed to the client as the server's instructions.
const MANUAL: &str = include_str!("../SKILL.md");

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
            "serverInfo": { "name": "herdrpromax", "version": env!("CARGO_PKG_VERSION") },
            "instructions": MANUAL,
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
            "name": "herdr_commands",
            "description": "Every command herdr_do takes, with its arguments and what it does.",
            "inputSchema": none,
        },
        {
            "name": "herdr_do",
            "description": "Run one HerdrProMax window command, like `herdr-app do`: spaces, tabs, panes, terminals, layout, overlays, mods, settings. herdr_commands lists them all.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "command": { "type": "string", "description": "The command, such as space.new, pane.split or layout.toggle" },
                    "args": { "type": "object", "description": "The command's arguments, as herdr_commands describes them" },
                },
                "required": ["command"],
            },
        },
        {
            "name": "herdr_ls",
            "description": "The spaces, their tabs and terminals, with ids and which are shown.",
            "inputSchema": none,
        },
        {
            "name": "herdr_status",
            "description": "The window's current layout, focus, overlays, zoom and file or mod errors.",
            "inputSchema": none,
        },
        {
            "name": "herdr_screenshot",
            "description": "A picture of the HerdrProMax window as it looks now.",
            "inputSchema": none,
        },
        {
            "name": "herdr_open_folder",
            "description": "Make a space in a folder on this computer and show it, opening HerdrProMax first if it is closed.",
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
        "herdr_commands" => Ok(crate::commands::listing()),
        "herdr_do" => match args.get("command").and_then(Value::as_str) {
            Some(command) => request(&json!({ "do": command, "args": args.get("args").cloned().unwrap_or(Value::Null) })),
            None => Err("command is required".into()),
        },
        "herdr_ls" => request(&json!({ "ls": true })),
        "herdr_status" => request(&json!({ "status": true })),
        "herdr_screenshot" => return screenshot(),
        "herdr_open_folder" => open_folder(&args),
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
    let socket = crate::mods::app_dir().join("herdr-app.sock");
    let mut stream = UnixStream::connect(&socket).map_err(|_| "HerdrProMax is not open (herdr_open_folder opens it)".to_string())?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(35)));
    let mut line = String::new();
    if stream.write_all(format!("{command}\n").as_bytes()).is_err() || BufReader::new(&stream).read_line(&mut line).is_err() {
        return Err("the window hung up".into());
    }
    serde_json::from_str(&line).map_err(|e| format!("the window answered something unreadable: {e}"))
}

fn screenshot() -> Value {
    let path = std::env::temp_dir().join(format!("herdrpromax-mcp-{}.png", std::process::id()));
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
        assert_eq!(init["result"]["serverInfo"]["name"], "herdrpromax");
        assert!(answer(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#).is_none());
        let list = ask(r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#);
        let names: Vec<_> = list["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["herdr_commands", "herdr_do", "herdr_ls", "herdr_status", "herdr_screenshot", "herdr_open_folder"]);
        assert_eq!(ask(r#"{"jsonrpc":"2.0","id":3,"method":"nope"}"#)["error"]["code"], -32601);
        assert_eq!(ask("not json")["error"]["code"], -32700);
    }

    #[test]
    fn lists_commands_and_checks_arguments() {
        let commands = ask(r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"herdr_commands"}}"#);
        assert_eq!(commands["result"]["isError"], false);
        assert!(commands["result"]["content"][0]["text"].as_str().unwrap().contains("space.new"));
        let missing = ask(r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"herdr_do","arguments":{}}}"#);
        assert_eq!(missing["result"]["isError"], true);
        let folder = ask(r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"herdr_open_folder","arguments":{"folder":"no/such/folder/anywhere"}}}"#);
        assert_eq!(folder["result"]["isError"], true);
    }
}
