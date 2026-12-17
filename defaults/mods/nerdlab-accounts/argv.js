// NerdLab: starts Claude in one given account, whichever is chosen for new terminals
// (`dir`: its folder; null: the usual ~/.claude). src/nerdlab/accounts.rs sees the
// variable in the command and leaves it alone. The same file in nerdlab-accounts and
// nerdlab-sleep (nerdlab/check-copies.py).

export function inAccount(argv, dir, windows) {
  if (!windows) return dir ? ["env", `CLAUDE_CONFIG_DIR=${dir}`, ...argv] : ["env", "-u", "CLAUDE_CONFIG_DIR", ...argv];
  const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
  return ["powershell.exe", "-NoLogo", "-NoExit", "-Command",
    `$env:CLAUDE_CONFIG_DIR = ${dir ? quote(dir) : "$null"}; & ${argv.map(quote).join(" ")}`];
}
