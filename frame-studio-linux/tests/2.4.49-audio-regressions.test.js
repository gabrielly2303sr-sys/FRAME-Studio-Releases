'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { prepareAudioGraph } = require('../stream-export.cjs');
const { resolveToolPath } = require('../media-export.cjs');

(async () => {
  const ffmpeg = resolveToolPath('ffmpeg') || 'ffmpeg';
  const ffprobe = resolveToolPath('ffprobe') || 'ffprobe';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-249-audio-'));
  try {
    const source = path.join(dir, 'youtube-style-vbr.mp3');
    const generated = spawnSync(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=2',
      '-ac', '1', '-c:a', 'libmp3lame', '-q:a', '4', '-write_xing', '1', source
    ], { encoding: 'utf8', timeout: 30000 });
    assert.equal(generated.status, 0, generated.stderr || 'Could not generate the MP3 regression fixture.');

    const warnings = [];
    const prepared = await prepareAudioGraph([{
      name: 'VBR MP3 trim', kind: 'audio', path: source,
      start: 0.1, inPoint: 0.4, outPoint: 1.4, speed: 1, volume: 100
    }], 2, { ffmpegPath: ffmpeg, ffprobePath: ffprobe, warnings });

    assert.equal(prepared.parts.length, 1, 'compressed audio must survive graph preparation');
    const part = prepared.parts[0];
    assert.deepEqual(part.inputArgs.slice(0, 2), ['-i', source], 'lossy audio uses decoded trimming, not input-side seeking');
    const graph = part.filters.join(';');
    assert.match(graph, /atrim=start=0\.400000:end=1\.400000/, 'trim points are applied after decoding');
    assert.match(graph, /aresample=48000:async=1:first_pts=0/, 'audio is resampled to the project mix rate');
    assert.match(graph, /aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo/, 'audio is normalized to float stereo');
    assert.match(graph, /afade=t=in:st=0:d=0\.001500/, 'a short safety fade is applied at the clip start');
    assert.match(graph, /afade=t=out:st=0\.998500:d=0\.001500/, 'a short safety fade is applied at the clip end');
    assert.deepEqual(warnings, [], 'valid VBR audio must not be dropped during graph preparation');

    const media = fs.readFileSync(path.join(__dirname, '..', 'media-export.cjs'), 'utf8');
    assert.ok((media.match(/aresample=48000:async=1:first_pts=0/g) || []).length >= 2, 'frame-sequence audio paths normalize remapped and ordinary clips');
    console.log('FRAME Studio 2.4.49 audio regressions: OK');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exit(1); });
