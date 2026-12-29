import zlib from 'node:zlib';

export interface FixtureEntry {
  name: string;
  content?: string;
  typeflag?: string; // 기본 '0' (파일), '5' 디렉토리, '2' 심링크, 'L' GNU longname, 'x' pax
}

/** 최소 유효 tar 헤더 조립 (파서는 체크섬을 검증하지 않는다) */
function makeHeader(name: string, size: number, typeflag: string): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf-8');
  header.write(size.toString(8).padStart(11, '0') + ' ', 124, 12, 'ascii');
  header.write(typeflag, 156, 1, 'ascii');
  header.write('ustar', 257, 'ascii');
  return header;
}

export function makeTarGz(entries: FixtureEntry[]): Buffer {
  const parts: Buffer[] = [];
  for (const e of entries) {
    const data = Buffer.from(e.content ?? '', 'utf-8');
    parts.push(makeHeader(e.name, data.length, e.typeflag ?? '0'));
    if (data.length > 0) {
      const padded = Buffer.alloc(Math.ceil(data.length / 512) * 512);
      data.copy(padded);
      parts.push(padded);
    }
  }
  parts.push(Buffer.alloc(1024)); // 종료 제로 블록 2개
  return zlib.gzipSync(Buffer.concat(parts));
}
