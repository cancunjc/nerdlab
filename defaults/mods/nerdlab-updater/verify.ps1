# NerdLab updater: checks a release manifest's ECDSA P-256 (SHA-256) signature
# against NerdLab's public key (passed by main.js). Exit 0 and "ok" when it
# verifies; exit 1 otherwise. The bytes checked are the file's, unchanged.
param([string]$Manifest, [string]$Signature, [string]$X, [string]$Y)

$ErrorActionPreference = 'Stop'
try {
    $point = New-Object Security.Cryptography.ECPoint
    $point.X = [Convert]::FromBase64String($X)
    $point.Y = [Convert]::FromBase64String($Y)
    $params = New-Object Security.Cryptography.ECParameters
    $params.Curve = [Security.Cryptography.ECCurve+NamedCurves]::nistP256
    $params.Q = $point
    $bytes = [IO.File]::ReadAllBytes($Manifest)
    $sig = [Convert]::FromBase64String(([IO.File]::ReadAllText($Signature)).Trim())
    if ([Security.Cryptography.ECDsa]::Create($params).VerifyData($bytes, $sig, [Security.Cryptography.HashAlgorithmName]::SHA256)) {
        'ok'
        exit 0
    }
    [Console]::Error.WriteLine('The update signature does not match NerdLab''s key')
} catch {
    [Console]::Error.WriteLine("Could not check the update signature: $($_.Exception.Message)")
}
exit 1
