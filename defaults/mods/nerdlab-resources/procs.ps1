# NerdLab: one snapshot of every process for the Resources window (nerdlab-resources).
# Prints tab-separated lines, nothing else:
#   S <logical CPUs> <total RAM KB> <free RAM KB> <now, 100 ns ticks>
#   P <pid> <parent pid> <working set bytes> <CPU time, 100 ns> <created, 100 ns ticks> <name>
# One CIM query per snapshot; the mod sums each terminal's process tree.
$ErrorActionPreference = 'SilentlyContinue'
$out = [Text.StringBuilder]::new()
$os = Get-CimInstance Win32_OperatingSystem -Property TotalVisibleMemorySize, FreePhysicalMemory
[void]$out.Append("S`t$([Environment]::ProcessorCount)`t$($os.TotalVisibleMemorySize)`t$($os.FreePhysicalMemory)`t$([DateTime]::UtcNow.Ticks)`n")
foreach ($p in Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, WorkingSetSize, KernelModeTime, UserModeTime, CreationDate, Name) {
  $created = if ($p.CreationDate) { $p.CreationDate.ToUniversalTime().Ticks } else { 0 }
  [void]$out.Append("P`t$($p.ProcessId)`t$($p.ParentProcessId)`t$($p.WorkingSetSize)`t$($p.KernelModeTime + $p.UserModeTime)`t$created`t$($p.Name)`n")
}
[Console]::Out.Write($out.ToString())
