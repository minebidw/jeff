# Windows & PowerShell Command-Line Execution

Apply these rules whenever running shell commands on this Windows machine across any workspace. They prevent recurring PowerShell, timeout, and artifact-capture failures.

## PowerShell syntax and safety

- **Quote literal paths with single quotes** whenever they may contain spaces, brackets, or special characters.
- **Avoid accidental expansion:** PowerShell expands `$variable` inside double-quoted strings; use single quotes when literal `$` text is intended.
- **Escape character:** PowerShell escapes with a backtick (`` ` ``), not a backslash (`\`).
- **Safe deletion:** Use `Remove-Item -LiteralPath` rather than loose glob deletion. Before recursive or forced deletion (`-Recurse -Force`), verify the exact target path and use `-WhatIf` if scope is uncertain.
- **Literal search:** Prefer `Select-String -SimpleMatch 'literal text'` when searching for literal text rather than regex.
- **Non-interactive execution:** Always avoid interactive prompts and pagers. Pass non-interactive flags where available (e.g. `git --no-pager`, `--color=never`, `CI=true`). Do not assume a workspace is a Git repository before invoking `git`.

## Long-running commands and timeout handling

Commands such as full builds (`cargo build`, `tsc`), test suites, benchmarks, profiling, and smoke suites may exceed the shell observation window. Never assume success or failure from an incomplete tool observation.

For any command likely to take more than a few seconds, or whose full output must be inspected:

1. Choose an ignored scratch/artifact directory (an existing gitignored directory in the workspace, or a subfolder under `$env:TEMP`) and redirect stdout and stderr to files.
2. Start the command with `Start-Process -PassThru` so a PID is known, and persist the child exit code to a file.
3. Poll the PID with `Get-Process -Id <pid> -ErrorAction SilentlyContinue` until it exits.
4. Read the exit-code file and redirected stdout/stderr files before drawing conclusions.

Example pattern:

```powershell
$runDir = Join-Path $env:TEMP 'cline-runs'
New-Item -ItemType Directory -Force -Path $runDir | Out-Null

$stdout   = Join-Path $runDir 'cmd.stdout.txt'
$stderr   = Join-Path $runDir 'cmd.stderr.txt'
$exitFile = Join-Path $runDir 'cmd.exit.txt'
Remove-Item -LiteralPath $stdout,$stderr,$exitFile -ErrorAction SilentlyContinue

$workDir = (Get-Location).Path
$script  = "& 'cargo.exe' test --color=never; Set-Content -LiteralPath '$exitFile' -Value `$LASTEXITCODE -Encoding ascii"

$p = Start-Process -FilePath (Get-Command powershell.exe).Source `
  -ArgumentList @('-NoProfile', '-NonInteractive', '-Command', $script) `
  -WorkingDirectory $workDir `
  -RedirectStandardOutput $stdout `
  -RedirectStandardError $stderr `
  -PassThru

Write-Output "PID=$($p.Id)"
```

Poll until finished:

```powershell
$p = Get-Process -Id <pid> -ErrorAction SilentlyContinue
if ($p) { "RUNNING CPU=$($p.CPU)" } else { 'COMPLETED' }
```

## Capturing output and exit codes

- **Preserve `$LASTEXITCODE` immediately:** Capture `$LASTEXITCODE` right after a native command completes, before running any subsequent command that could overwrite it:

  ```powershell
  & node.exe node_modules/typescript/bin/tsc --noEmit |
    Out-File -FilePath $stdout -Encoding utf8
  Set-Content -LiteralPath $exitFile -Value $LASTEXITCODE -Encoding ascii
  ```

- **Check both output and exit code:** Always inspect both the redirected output files and the recorded exit-code file.
- **Trust process artifacts over shell timeout wrappers:** If the shell integration reports that completion could not be observed—or reports exit code `1` after starting a background process—check whether the PID is still running and inspect the redirected files. The process exit-code file and logs are authoritative.
- **Avoid massive terminal output:** Redirect verbose output to files and inspect the relevant sections instead of flooding the terminal buffer.

## Transparency, helper scripts, and artifacts

- **No hidden helpers:** Never create hidden or obfuscated scripts to work around shell limitations.
- **Visible helpers only:** If a helper script is genuinely useful (e.g. a multi-process smoke test or validation harness), save it as a visible file, briefly explain what it does before running it, and keep temporary scripts/artifacts inside an ignored workspace directory or `$env:TEMP`.
- **Structured validation results:** When a helper validates behavior, record the command, exit status, stdout/stderr, duration, and assertion outcomes in a JSON result artifact so results can be audited.
- **Keep the workspace clean:** Use descriptive filenames (e.g. `typecheck.stdout.txt`, `cargo-test.exit.txt`), preserve logs needed for final verification, and avoid leaving untracked scratch files in tracked directories.
