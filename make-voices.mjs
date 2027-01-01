// 해설과 팀 라디오 음성(voices.js) 만들기. macOS 전용: node make-voices.mjs
// index.html의 대사를 바꾸면 다시 실행해야 함. 문장 하나 = 음성 하나 (8비트 mu-law, base64)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const html = readFileSync(new URL('index.html', import.meta.url), 'utf8');
const read = name => eval(`(${html.match(new RegExp(`const ${name} = ([\\s\\S]*?);( //.*)?\n(?=const|//)`))[1]})`);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const VALUES = { // 대사의 {자리}에 들어갈 수 있는 모든 값
  d: [...html.matchAll(/drivers: \['([^']+)', '([^']+)'\]/g)].flatMap(m => [m[1], m[2]]).map(n => n.split(' ').pop()),
  p: range(1, 20), c: range(2, 19), n: range(1, 99), t: range(1, 20), S: ['Right', 'Left'], s: ['right', 'left'],
};
const strings = x => typeof x === 'string' ? [x] : typeof x === 'object' ? Object.values(x).flatMap(strings) : [];
const sentences = x => [...new Set(strings(x).flatMap(text => text.match(/[^.!?]+[.!?]/g)).flatMap(line => {
  const key = line.match(/\{(\w)\}/)?.[1];
  return (key ? VALUES[key].map(v => line.replace(`{${key}}`, v)) : [line]).map(text => text.trim());
}))];
const SETS = {
  radio: { voice: 'Daniel', words: 205, rate: 8000, lines: sentences([read('RADIO'), 'Turn {t}.']) },
  commentary: { voice: 'Samantha', words: 205, rate: 16000, lines: sentences([read('COMMENTARY'), read('COLOUR'), read('RAIN_COLOUR'), read('NIGHT_COLOUR'), read('FLAG')]) },
};

const mulaw = v => { // -1~1 -> 8비트
  const s = Math.min(32635, Math.abs(v) * 32767) + 132, e = Math.floor(Math.log2(s)) - 7;
  return ~((v < 0 ? 128 : 0) | e << 4 | (s >> e + 3) & 15) & 255;
};
const dir = mkdtempSync(`${tmpdir()}/voices-`), out = {};
for (const [set, { voice, words, rate, lines }] of Object.entries(SETS)) {
  out[set] = { rate, lines: {} };
  for (const line of lines) {
    execFileSync('say', ['-v', voice, '-r', String(words), '-o', `${dir}/a.wav`, `--data-format=LEI16@${rate}`, line]);
    const wav = readFileSync(`${dir}/a.wav`), at = wav.indexOf('data') + 8;
    const x = Float32Array.from({ length: (wav.length - at) >> 1 }, (_, i) => wav.readInt16LE(at + i * 2) / 32768);
    const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), loud = v => Math.abs(v) > peak * 0.015;
    const cut = x.slice(Math.max(0, x.findIndex(loud) - rate * 0.01), x.findLastIndex(loud) + rate * 0.03); // 앞뒤 무음 제거
    out[set].lines[line] = Buffer.from(Array.from(cut, v => mulaw(v / peak * 0.9))).toString('base64');
  }
}
rmSync(dir, { recursive: true });
writeFileSync(new URL('voices.js', import.meta.url), `window.VOICES = ${JSON.stringify(out)};\n`);
