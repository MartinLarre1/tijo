# Sintetiza un texto con una voz de Windows (SAPI) a un WAV y anota cuándo empieza cada palabra.
# Solo para generar muestras de prueba (lo llama make-speech-sample.mjs). Solo Windows.
#
# Salida de eventos: una línea por palabra, separada por tabuladores: segundos <TAB> palabra.
param(
  [Parameter(Mandatory = $true)][string]$VoiceName,
  [Parameter(Mandatory = $true)][string]$TextFile,
  [Parameter(Mandatory = $true)][string]$WavOut,
  [Parameter(Mandatory = $true)][string]$EventsOut
)

Add-Type -AssemblyName System.Speech
Add-Type -ReferencedAssemblies System.Speech -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Speech.Synthesis;

public class SpeakRecorder {
  public List<string> Lines = new List<string>();
  public void Attach(SpeechSynthesizer synth) {
    synth.SpeakProgress += delegate(object sender, SpeakProgressEventArgs e) {
      Lines.Add(e.AudioPosition.TotalSeconds.ToString("F3", CultureInfo.InvariantCulture) + "\t" + e.Text);
    };
  }
}
"@

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SelectVoice($VoiceName)
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(
  16000,
  [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
  [System.Speech.AudioFormat.AudioChannel]::Mono)
$synth.SetOutputToWaveFile($WavOut, $format)

$recorder = New-Object SpeakRecorder
$recorder.Attach($synth)

$text = [System.IO.File]::ReadAllText($TextFile, [System.Text.Encoding]::UTF8)
$synth.Speak($text)
$synth.SetOutputToNull()
$synth.Dispose()

[System.IO.File]::WriteAllLines($EventsOut, $recorder.Lines, (New-Object System.Text.UTF8Encoding($false)))
