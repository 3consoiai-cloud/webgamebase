/* Zero-Dependency ISO/IEC 18004 QR Code SVG Generator (Versions 1..12, EC Level M) */
(function (global) {
  "use strict";

  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGenerator(ecLen);
    const res = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res[0];
      res.copyWithin(0, 1);
      res[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          res[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return res;
  }

  // [version, totalDataCodewords, ecPerBlock, [[blockCount, dataLen]...], alignmentCenters]
  const VERSIONS = [
    [1, 16, 10, [[1, 16]], []],
    [2, 28, 16, [[1, 28]], [6, 18]],
    [3, 44, 26, [[1, 44]], [6, 22]],
    [4, 64, 18, [[2, 32]], [6, 26]],
    [5, 86, 24, [[2, 43]], [6, 30]],
    [6, 108, 16, [[4, 27]], [6, 34]],
    [7, 124, 18, [[4, 31]], [6, 22, 38]],
    [8, 154, 22, [[2, 38], [2, 39]], [6, 24, 42]],
    [9, 182, 22, [[3, 36], [2, 37]], [6, 26, 46]],
    [10, 216, 26, [[4, 43], [1, 44]], [6, 28, 50]],
    [11, 254, 30, [[1, 50], [4, 51]], [6, 30, 54]],
    [12, 290, 22, [[6, 36], [2, 37]], [6, 32, 58]],
  ];

  function bchFormatBits(mask) {
    const data = mask & 7; // EC Level M = 00
    let rem = data << 10;
    for (let i = 4; i >= 0; i--) {
      if (rem & (1 << (i + 10))) rem ^= 0x537 << i;
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function bchVersionBits(ver) {
    let rem = ver << 12;
    for (let i = 5; i >= 0; i--) {
      if (rem & (1 << (i + 12))) rem ^= 0x1f25 << i;
    }
    return (ver << 12) | rem;
  }

  function maskPredicate(mask, r, c) {
    switch (mask) {
      case 0: return ((r + c) & 1) === 0;
      case 1: return (r & 1) === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (((r >> 1) + Math.floor(c / 3)) & 1) === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return ((((r * c) % 2) + ((r * c) % 3)) & 1) === 0;
      case 7: return ((((r + c) % 2) + ((r * c) % 3)) & 1) === 0;
      default: return false;
    }
  }

  function penaltyScore(grid, size) {
    let score = 0;
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (grid[r][c] === grid[r][c - 1]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (grid[r][c] === grid[r - 1][c]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = grid[r][c];
        if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
          score += 3;
        }
      }
    }
    return score;
  }

  function encodeMatrix(text) {
    const bytes = new TextEncoder().encode(String(text || ""));
    const spec = VERSIONS.find((v) => {
      const headerBytes = v[0] >= 10 ? 3 : 2;
      return bytes.length + headerBytes <= v[1];
    });
    if (!spec) throw new Error("URL too long for QR Version 1..12");

    const [ver, totalDataCw, ecPerBlock, blockGroups, alignCenters] = spec;
    const size = ver * 4 + 17;
    const charCountBits = ver >= 10 ? 16 : 8;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(bytes.length, charCountBits);
    for (const b of bytes) pushBits(b, 8);
    const totalDataBits = totalDataCw * 8;
    for (let i = 0; i < 4 && bits.length < totalDataBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const dataCw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataCw.push(b);
    }
    let padToggle = 0;
    while (dataCw.length < totalDataCw) {
      dataCw.push(padToggle ? 0x11 : 0xec);
      padToggle ^= 1;
    }

    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, len] of blockGroups) {
      for (let i = 0; i < count; i++) {
        const block = dataCw.slice(offset, offset + len);
        offset += len;
        dataBlocks.push(block);
        ecBlocks.push(rsRemainder(block, ecPerBlock));
      }
    }
    const interleaved = [];
    const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
    for (let i = 0; i < maxDataLen; i++) {
      for (const b of dataBlocks) if (i < b.length) interleaved.push(b[i]);
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (const b of ecBlocks) interleaved.push(b[i]);
    }

    const base = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
    const setFunc = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      base[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const inSquare = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark =
            inSquare &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
              (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFunc(r0 + dr, c0 + dc, dark);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    for (const r of alignCenters) {
      for (const c of alignCenters) {
        if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(r + dr, c + dc, dark);
          }
        }
      }
    }

    for (let i = 8; i < size - 8; i++) {
      if (!isFunc[6][i]) setFunc(6, i, (i & 1) === 0);
      if (!isFunc[i][6]) setFunc(i, 6, (i & 1) === 0);
    }

    for (let i = 0; i <= 8; i++) {
      if (!isFunc[8][i]) setFunc(8, i, 0);
      if (!isFunc[i][8]) setFunc(i, 8, 0);
    }
    for (let i = 0; i < 8; i++) {
      setFunc(8, size - 1 - i, 0);
      setFunc(size - 1 - i, 8, 0);
    }
    setFunc(size - 8, 8, 1);

    if (ver >= 7) {
      const vBits = bchVersionBits(ver);
      for (let i = 0; i < 18; i++) {
        const bit = (vBits >> i) & 1;
        const r = Math.floor(i / 3);
        const c = size - 11 + (i % 3);
        setFunc(r, c, bit);
        setFunc(c, r, bit);
      }
    }

    const dataGrid = base.map((row) => new Uint8Array(row));
    let bitIdx = 0;
    const totalBits = interleaved.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const upward = (((right + 1) >> 1) & 1) === 0;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFunc[r][c]) {
            let dark = 0;
            if (bitIdx < totalBits) {
              dark = (interleaved[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            dataGrid[r][c] = dark;
          }
        }
      }
    }

    let bestGrid = null;
    let bestPenalty = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      const g = dataGrid.map((row) => new Uint8Array(row));
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunc[r][c] && maskPredicate(mask, r, c)) {
            g[r][c] ^= 1;
          }
        }
      }
      const fmt = bchFormatBits(mask);
      for (let i = 0; i <= 5; i++) g[8][i] = (fmt >> (14 - i)) & 1;
      g[8][7] = (fmt >> 8) & 1;
      g[8][8] = (fmt >> 7) & 1;
      g[7][8] = (fmt >> 6) & 1;
      for (let i = 9; i < 15; i++) g[14 - i][8] = (fmt >> (14 - i)) & 1;
      for (let i = 0; i < 8; i++) g[8][size - 1 - i] = (fmt >> i) & 1;
      for (let i = 8; i < 15; i++) g[size - 15 + i][8] = (fmt >> i) & 1;
      g[size - 8][8] = 1;

      const p = penaltyScore(g, size);
      if (p < bestPenalty) {
        bestPenalty = p;
        bestGrid = g;
      }
    }

    return { size, grid: bestGrid };
  }

  function encode(text) {
    const { size, grid: bestGrid } = encodeMatrix(text);
    const quiet = 4;
    const dim = size + quiet * 2;
    const parts = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (bestGrid[r][c]) {
          parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
        }
      }
    }
    const safeLabel = String(text || "").replace(/"/g, "&quot;");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="QR Code for ${safeLabel}"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${parts.join("")}" fill="#090d1a"/></svg>`;
  }

  global.QRCodeSVG = { encode, encodeMatrix };
})(window);
