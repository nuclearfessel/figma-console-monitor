# Allow inbound TCP 9323 for Figma Console Monitor LAN relay (current user / private profiles).
# Run elevated PowerShell once:
#   powershell -ExecutionPolicy Bypass -File scripts\add-firewall-rule.ps1

$ruleName = "Figma Console Monitor LAN Relay"
$port = 9323

$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host "Rule already exists: $ruleName"
  exit 0
}

New-NetFirewallRule `
  -DisplayName $ruleName `
  -Direction Inbound `
  -Action Allow `
  -Protocol TCP `
  -LocalPort $port `
  -Profile Private `
  -Description "Wi-Fi relay for Figma Console Monitor Android companion"
Write-Host "Created inbound allow rule on TCP $port (Private profile)."
