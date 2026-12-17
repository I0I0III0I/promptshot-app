$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$out = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../out/v2-ocr/fixtures'))
[IO.Directory]::CreateDirectory($out) | Out-Null
$french = 'SYNTH {0}t{0} fran{1}ais d{0}j{2} No{3}l' -f [char]0xE9, [char]0xE7, [char]0xE0, [char]0xEB
$cases = @(
    @{ Name = 'en-US'; Text = 'SYNTH English local OCR'; Expected = 'SYNTH English local OCR' },
    @{ Name = 'fr-FR'; Text = $french; Expected = $french }
)
foreach ($case in $cases) {
    $bitmap = New-Object Drawing.Bitmap(1400, 160, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    $font = New-Object Drawing.Font('Arial', 42, [Drawing.FontStyle]::Regular, [Drawing.GraphicsUnit]::Pixel)
    try {
        $graphics.Clear([Drawing.Color]::White)
        $graphics.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
        $graphics.DrawString($case.Text, $font, [Drawing.Brushes]::Black, 24, 40)
        $bitmap.Save((Join-Path $out ($case.Name + '.png')), [Drawing.Imaging.ImageFormat]::Png)
        $rect = New-Object Drawing.Rectangle(0, 0, 1400, 160)
        $data = $bitmap.LockBits($rect, [Drawing.Imaging.ImageLockMode]::ReadOnly, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
        try {
            if ($data.Stride -ne 5600) { throw 'Unexpected SYNTH stride' }
            $bytes = New-Object byte[](896000)
            [Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $bytes.Length)
            [IO.File]::WriteAllBytes((Join-Path $out ($case.Name + '.bgra')), $bytes)
        } finally { $bitmap.UnlockBits($data) }
        [IO.File]::WriteAllText((Join-Path $out ($case.Name + '.txt')), $case.Expected, (New-Object Text.UTF8Encoding($false)))
    } finally {
        $font.Dispose()
        $graphics.Dispose()
        $bitmap.Dispose()
    }
}
Write-Output "SYNTH only: 2 fixtures, 1400x160 opaque BGRA and PNG, $out"
