// 버크만 참여자 명단(이름, 휴대폰, 이메일)을 엑셀이나 CSV에서 읽습니다. birkman.html과 birkman-admin.html이 함께 씁니다.
// 파일은 이 브라우저 안에서만 읽고, 파일 자체를 어디로도 보내지 않습니다. 엑셀 읽기 부분은 roomz.html과 같은 코드입니다.
window.BirkmanPeople = (() => {
  function decodeText(buffer) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
    catch { return new TextDecoder("euc-kr").decode(buffer); } // 한글 엑셀이 저장한 CSV
  }

  // 쉼표·탭으로 나뉜 글을 표로 바꿉니다. 따옴표 안의 쉼표와 줄바꿈을 지킵니다.
  function parseDelimited(text) {
    text = text.replace(/^﻿/, "");
    const first = text.split(/\r?\n/, 1)[0];
    const delim = first.includes("\t") ? "\t" : first.includes(",") ? "," : first.includes(";") ? ";" : "\t";
    const rows = [];
    let row = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
        else cell += ch;
      } else if (ch === '"' && cell === "") quoted = true;
      else if (ch === delim) { row.push(cell.trim()); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cell.trim()); rows.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell.trim()); rows.push(row); }
    return rows.filter((r) => r.some((c) => c !== ""));
  }

  // ── 엑셀(.xlsx) 읽기: 압축을 풀어 첫 번째 시트의 칸들을 꺼냅니다. 외부 프로그램 없이 브라우저 기능만 씁니다. ──
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream !== "function") throw new Error("이 브라우저에서는 엑셀 파일을 바로 읽을 수 없어요. 아래 칸에 직접 적어 주세요.");
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unzip(buffer, wanted) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);
    let end = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) throw new Error("엑셀 파일이 아니거나 손상된 파일이에요.");
    const total = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    const out = new Map();
    for (let n = 0; n < total && at + 46 <= bytes.length; n++) {
      if (view.getUint32(at, true) !== 0x02014b50) break;
      const method = view.getUint16(at + 10, true);
      const size = view.getUint32(at + 20, true);
      const nameLen = view.getUint16(at + 28, true);
      const extraLen = view.getUint16(at + 30, true);
      const commentLen = view.getUint16(at + 32, true);
      const local = view.getUint32(at + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
      at += 46 + nameLen + extraLen + commentLen;
      if (!wanted(name)) continue;
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      out.set(name, method === 0 ? data : await inflateRaw(data));
    }
    return out;
  }

  async function readXlsx(buffer) {
    const files = await unzip(buffer, (name) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name));
    const xml = (name) => { const data = files.get(name); return data ? new DOMParser().parseFromString(new TextDecoder().decode(data), "application/xml") : null; };
    const all = (node, tag) => Array.from(node.getElementsByTagNameNS("*", tag));

    // 첫 번째 시트가 어느 파일인지 찾습니다.
    let sheetName = "";
    const book = xml("xl/workbook.xml");
    const rels = xml("xl/_rels/workbook.xml.rels");
    if (book && rels) {
      const first = all(book, "sheet")[0];
      const rid = first ? first.getAttribute("r:id") || first.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") : "";
      const rel = all(rels, "Relationship").find((r) => r.getAttribute("Id") === rid);
      const target = rel ? rel.getAttribute("Target") || "" : "";
      if (target) sheetName = target.startsWith("/") ? target.slice(1) : "xl/" + target;
    }
    if (!files.has(sheetName)) sheetName = [...files.keys()].filter((n) => n.startsWith("xl/worksheets/")).sort()[0] || "";
    const sheet = xml(sheetName);
    if (!sheet) throw new Error("엑셀 파일에서 시트를 찾지 못했어요.");

    // 글자 칸은 '공유 문자열' 목록의 번호로 저장돼 있습니다. (한글 발음 표시 rPh는 뺍니다)
    const strings = [];
    const shared = xml("xl/sharedStrings.xml");
    if (shared) for (const si of all(shared, "si")) strings.push(all(si, "t").filter((t) => t.parentNode.localName !== "rPh").map((t) => t.textContent).join(""));

    const grid = [];
    for (const row of all(sheet, "row")) {
      const cells = [];
      for (const c of all(row, "c")) {
        const letters = (c.getAttribute("r") || "").replace(/\d/g, "");
        let col = 0;
        for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
        const type = c.getAttribute("t");
        const v = all(c, "v")[0];
        let value;
        if (type === "s") value = strings[Number(v ? v.textContent : -1)] || "";
        else if (type === "inlineStr") value = all(c, "t").map((t) => t.textContent).join("");
        else value = v ? v.textContent : "";
        if (type !== "s" && /^[\d.]+E\+?\d+$/i.test(value)) value = String(Math.round(Number(value))); // 1.01E9처럼 적힌 큰 숫자
        cells[letters ? col - 1 : cells.length] = value;
      }
      grid.push(Array.from(cells, (x) => (x == null ? "" : String(x).trim())));
    }
    return grid.filter((r) => r.some((c) => c !== ""));
  }

  async function readTableFile(file) {
    if (file.size > 10 * 1024 * 1024) throw new Error("파일이 너무 커요 (10MB까지).");
    const buffer = await file.arrayBuffer();
    const head = new Uint8Array(buffer.slice(0, 4));
    if (head[0] === 0x50 && head[1] === 0x4b) return readXlsx(buffer);
    if (head[0] === 0xd0 && head[1] === 0xcf) throw new Error("예전 엑셀 형식(.xls)은 읽을 수 없어요. 엑셀에서 '다른 이름으로 저장'으로 .xlsx나 .csv로 저장해 주세요.");
    return parseDelimited(decodeText(buffer));
  }

  // 엑셀이 번호를 숫자로 저장하면 맨 앞의 0이 지워집니다. 다시 붙이고 010-0000-0000 꼴로 맞춥니다.
  function tidyPhone(value) {
    let d = String(value || "").replace(/\.0+$/, "").replace(/\D/g, "");
    if (/^8210\d{8}$/.test(d)) d = "0" + d.slice(2);
    if (/^1[016789]\d{7,8}$/.test(d)) d = "0" + d;
    return /^01\d{8,9}$/.test(d) ? d.replace(/^(01\d)(\d{3,4})(\d{4})$/, "$1-$2-$3") : String(value || "").trim();
  }
  const isPhone = (v) => /^01\d{8,9}$/.test(String(v).replace(/\D/g, "").replace(/^8210/, "010"));
  const isEmail = (v) => /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(String(v).trim());

  // 표에서 사람을 찾습니다. 칸 이름 줄이 있으면 그 칸만 보고, 없으면 글자 모양으로 알아봅니다.
  function toPeople(grid) {
    const kind = (c) => /이메일|메일|e-?mail/i.test(c) ? "email" : /휴대|핸드폰|전화|연락처|^번호$|phone/i.test(c) ? "phone" : /이름|성함|성명|^name$/i.test(c) ? "name" : "";
    const headAt = grid.findIndex((row) => { const k = row.filter((c) => c.length <= 20 && !/@|\d{4}/.test(c)).map(kind); return k.includes("name") && (k.includes("phone") || k.includes("email")); });
    const people = [];
    if (headAt >= 0) {
      const col = {};
      grid[headAt].forEach((c, i) => { const k = kind(c); if (k && col[k] === undefined) col[k] = i; });
      for (const row of grid.slice(headAt + 1)) people.push({ name: row[col.name] || "", phone: row[col.phone] || "", email: row[col.email] || "" });
    } else {
      for (const row of grid) {
        const email = row.find(isEmail) || "", phone = row.find((c) => c !== email && isPhone(tidyPhone(c))) || "";
        if (email || phone) people.push({ name: row.find((c) => c && c !== email && c !== phone && !/^\d+$/.test(c)) || "", phone, email });
      }
    }
    return people.filter((p) => p.name || p.phone || p.email)
      .map((p) => ({ name: p.name.replace(/\s+/g, " ").trim().slice(0, 40), phone: tidyPhone(p.phone), email: p.email.replace(/^mailto:/i, "").trim() }));
  }

  async function read(file) {
    const people = toPeople(await readTableFile(file));
    if (!people.length) throw new Error("파일에서 참여자를 찾지 못했어요. 양식을 내려받아 이름, 휴대폰, 이메일을 채운 뒤 올려 주세요.");
    return people;
  }
  return { read, isPhone, isEmail, tidyPhone };
})();
