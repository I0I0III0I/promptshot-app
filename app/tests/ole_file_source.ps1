param([Parameter(Mandatory=$true)][string]$Path)
# Test-only real Windows OLE file source; never reads a user's file.
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$file = [System.IO.Path]::GetFullPath($Path)
if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'SYNTH file missing' }
$form = New-Object System.Windows.Forms.Form
$form.Text = 'PromptShot SYNTH OLE source'
$form.StartPosition = 'Manual'
$form.Location = New-Object System.Drawing.Point(10,10)
$form.Size = New-Object System.Drawing.Size(180,110)
$form.TopMost = $true
$button = New-Object System.Windows.Forms.Button
$button.Text = 'Drag SYNTH PNG'
$button.Dock = 'Fill'
$button.Add_MouseDown({
    if ($_.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
        $data = New-Object System.Windows.Forms.DataObject
        $data.SetData([System.Windows.Forms.DataFormats]::FileDrop, [string[]]@($file))
        [void]$button.DoDragDrop($data, [System.Windows.Forms.DragDropEffects]::Copy)
    }
})
$form.Controls.Add($button)
[void]$form.ShowDialog()
$form.Dispose()
