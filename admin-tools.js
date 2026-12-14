/* =====================================================================
   管理者工具（index.html 與 interdisciplinary.html 共用）
   - 一鍵排名：不等所有委員評完，直接以目前已評分數的平均排名
   - 輸出 Word：名次／單位／教案／團隊成員（.docx）
   需由頁面先定義：CONFIG、DATA、STORE_KEY、reviewerList、totalScore、fmt、esc、render、$
   ===================================================================== */

/* ---------- 一鍵排名狀態（存於管理者瀏覽器）---------- */
const FORCE_RANK_KEY = STORE_KEY + "_force_rank";
const ForceRank = {
  get(){
    try{ return JSON.parse(localStorage.getItem(FORCE_RANK_KEY)) || null; }catch(e){ return null; }
  },
  set(on){
    try{
      if(on) localStorage.setItem(FORCE_RANK_KEY, JSON.stringify({ at:new Date().toISOString() }));
      else localStorage.removeItem(FORCE_RANK_KEY);
      return true;
    }catch(e){ return false; }
  }
};

/* 每案：各委員紀錄 + 平均（只計已評分的委員） */
function adminRows(){
  const all = DATA.getAll();
  const reviewers = reviewerList();
  const rows = CONFIG.cases.map(c=>{
    const per = reviewers.map(r=>{
      const rec = (all[r.username]&&all[r.username][c.id]) || null;
      return { ...r, rec, done: !!(rec&&rec.submitted), total: rec&&rec.submitted? totalScore(rec):null };
    });
    const subs = per.filter(p=>p.done);
    const avg = subs.length? subs.reduce((a,p)=>a+p.total,0)/subs.length : null;
    return { c, per, subs:subs.length, avg };
  });
  return { all, reviewers, rows };
}

/* 排名：
   一般模式 → 所有委員皆評完才列名次；
   一鍵排名 → 只要有任一委員評分即列名次（平均只計已評分委員）。
   同分並列，後續名次跳號（1、1、3）。 */
function computeRanking(rows, reviewerCount){
  const forced = !!ForceRank.get();
  const eligible = r => forced ? r.subs>0 : (reviewerCount>0 && r.subs===reviewerCount);
  const key = r => r.avg==null ? -1 : Math.round(r.avg*1000)/1000;
  const ranked = [...rows].sort((a,b)=>{
    const ea=eligible(a), eb=eligible(b);
    if(ea!==eb) return ea? -1 : 1;
    return (key(b)-key(a)) || (a.c.id-b.c.id);
  });
  const rankMap = {}; let lastKey=null, lastRank=0;
  ranked.forEach((r,i)=>{
    if(eligible(r)){
      if(key(r)!==lastKey) lastRank=i+1;
      rankMap[r.c.id]=lastRank; lastKey=key(r);
    } else rankMap[r.c.id]=null;
  });
  return { ranked, rankMap, forced };
}

/* 排名區塊的按鈕與提示 */
function rankControlsHtml(){
  const fr = ForceRank.get();
  if(!fr) return `<button class="btn-mini btn-rank" onclick="forceRank()">一鍵排名</button>`;
  return `<button class="btn-mini ghost" onclick="cancelForceRank()">取消一鍵排名</button>`;
}
function rankBannerHtml(){
  const fr = ForceRank.get();
  if(!fr) return "";
  const t = new Date(fr.at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
  return `<div class="rank-banner"><b>已一鍵排名</b>（${esc(t)} 確定）：以目前已評分數的平均排名，未評分的委員不計入平均。若之後有新的評分，名次會隨之更新。</div>`;
}

window.forceRank = function(){
  const { reviewers, rows } = adminRows();
  const lines = reviewers.map(r=>{
    const miss = rows.filter(x=>!x.per.find(p=>p.username===r.username).done).length;
    return miss ? `・${r.name}：${miss} 案未評` : null;
  }).filter(Boolean);
  const none = rows.filter(r=>r.subs===0).map(r=>`第 ${r.c.id} 案`);
  let msg = "確定以目前的分數直接排名嗎？\n\n";
  msg += lines.length ? "尚未完成評分：\n"+lines.join("\n")+"\n\n" : "所有委員皆已完成評分。\n\n";
  msg += "各案平均只計入已評分的委員。";
  if(none.length) msg += "\n"+none.join("、")+" 尚無任何分數，不列名次。";
  if(!confirm(msg)) return;
  if(!ForceRank.set(true)){ alert("此瀏覽器無法儲存排名設定，請允許網站儲存空間。"); return; }
  render();
};
window.cancelForceRank = function(){
  if(!confirm("取消一鍵排名，恢復「所有委員皆評完才列名次」的規則？")) return;
  ForceRank.set(false); render();
};

/* =====================================================================
   輸出 Word（.docx，不依賴外部函式庫）
   ===================================================================== */
window.exportWord = function(){
  if(!SESSION || SESSION.role!=="admin") return;
  const { reviewers, rows } = adminRows();
  const { ranked, rankMap, forced } = computeRanking(rows, reviewers.length);
  const unranked = ranked.filter(r=>rankMap[r.c.id]==null).length;
  if(unranked){
    const tip = forced
      ? `有 ${unranked} 案尚無任何分數，名次欄會留白。`
      : `有 ${unranked} 案尚未經所有委員評完，名次欄會留白。\n若要以目前分數排名，請先按「一鍵排名」。`;
    if(!confirm(tip+"\n\n仍要輸出 Word 嗎？")) return;
  }
  const data = ranked.map(r=>({
    rank: rankMap[r.c.id]!=null ? String(rankMap[r.c.id]) : "",
    unit: r.c.unit || "",
    // 教案名稱若只是單位名稱的暫代標題，留白讓管理者自行填寫
    title: (r.c.title && r.c.title!==r.c.unit) ? r.c.title : "",
    members: Array.isArray(r.c.members) ? r.c.members.join("、") : (r.c.members || ""),
  }));
  const blob = buildRankDocx(CONFIG.exportTitle || "OSCE 教案甄選成績排名", CONFIG.org, data);
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = (CONFIG.exportTitle || "OSCE教案甄選成績排名").replace(/\s+/g,"") + "_" +
    new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}) + ".docx";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};

function rocDate(d){
  const p = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'numeric',day:'numeric'})
    .formatToParts(d).reduce((o,x)=>(o[x.type]=x.value,o),{});
  return `中華民國 ${Number(p.year)-1911} 年 ${Number(p.month)} 月 ${Number(p.day)} 日`;
}

function buildRankDocx(title, org, data){
  const x = s => String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,"");
  const font = `<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="標楷體" w:cs="Times New Roman"/>`;
  const run = (text,{sz=24,b=false}={}) =>
    `<w:r><w:rPr>${font}${b?'<w:b/>':''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/><w:lang w:eastAsia="zh-TW"/></w:rPr><w:t xml:space="preserve">${x(text)}</w:t></w:r>`;
  const para = (text,{jc="left",sz=24,b=false,after=0}={}) =>
    `<w:p><w:pPr><w:spacing w:before="0" w:after="${after}"/><w:jc w:val="${jc}"/></w:pPr>${text?run(text,{sz,b}):''}</w:p>`;
  // A4，左右邊界 2 cm → 可用寬度 9638 twips
  const widths = [1000, 2400, 3800, 2438];
  const cell = (text,w,{head=false,jc="center"}={}) =>
    `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${head?'<w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/>':''}<w:vAlign w:val="center"/></w:tcPr>` +
    para(text,{jc,b:head,sz:24}) + `</w:tc>`;
  const border = t => `<w:${t} w:val="single" w:sz="6" w:space="0" w:color="000000"/>`;
  const headRow = `<w:tr><w:trPr><w:tblHeader/><w:trHeight w:val="500"/></w:trPr>` +
    ["名次","單位","教案","團隊成員"].map((h,i)=>cell(h,widths[i],{head:true})).join("") + `</w:tr>`;
  const bodyRows = data.map(d=>`<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="560"/></w:trPr>` +
    cell(d.rank,widths[0]) + cell(d.unit,widths[1]) + cell(d.title,widths[2],{jc:"left"}) + cell(d.members,widths[3],{jc:"left"}) +
    `</w:tr>`).join("");
  const table = `<w:tbl><w:tblPr><w:tblW w:w="9638" w:type="dxa"/><w:jc w:val="center"/>` +
    `<w:tblBorders>${["top","left","bottom","right","insideH","insideV"].map(border).join("")}</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${widths.map(w=>`<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${headRow}${bodyRows}</w:tbl>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` +
    para(title,{jc:"center",sz:36,b:true,after:120}) +
    para(org,{jc:"center",sz:24,after:60}) +
    para("製表日期："+rocDate(new Date()),{jc:"right",sz:22,after:120}) +
    table + para("") +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1134" w:bottom="1418" w:left="1134" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>` +
    `</w:body></w:document>`;

  const files = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ["word/document.xml", documentXml],
  ];
  return new Blob([zipStore(files)],{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
}

/* 最小 ZIP（不壓縮）寫入器 */
const CRC_TABLE = (()=>{ const t=new Uint32Array(256); for(let n=0;n<256;n++){ let c=n; for(let k=0;k<8;k++) c = c&1 ? 0xEDB88320^(c>>>1) : c>>>1; t[n]=c>>>0; } return t; })();
function crc32(bytes){ let c=0xFFFFFFFF; for(let i=0;i<bytes.length;i++) c=CRC_TABLE[(c^bytes[i])&255]^(c>>>8); return (c^0xFFFFFFFF)>>>0; }
function zipStore(files){
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
  const dosDate = ((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
  const parts=[], central=[]; let offset=0;
  files.forEach(([name,text])=>{
    const nameB=enc.encode(name), data=enc.encode(text), crc=crc32(data);
    const h=new DataView(new ArrayBuffer(30));
    h.setUint32(0,0x04034b50,true); h.setUint16(4,20,true); h.setUint16(6,0x0800,true); h.setUint16(8,0,true);
    h.setUint16(10,dosTime,true); h.setUint16(12,dosDate,true); h.setUint32(14,crc,true);
    h.setUint32(18,data.length,true); h.setUint32(22,data.length,true); h.setUint16(26,nameB.length,true); h.setUint16(28,0,true);
    parts.push(new Uint8Array(h.buffer), nameB, data);
    const cd=new DataView(new ArrayBuffer(46));
    cd.setUint32(0,0x02014b50,true); cd.setUint16(4,20,true); cd.setUint16(6,20,true); cd.setUint16(8,0x0800,true); cd.setUint16(10,0,true);
    cd.setUint16(12,dosTime,true); cd.setUint16(14,dosDate,true); cd.setUint32(16,crc,true);
    cd.setUint32(20,data.length,true); cd.setUint32(24,data.length,true); cd.setUint16(28,nameB.length,true);
    cd.setUint32(42,offset,true);
    central.push(new Uint8Array(cd.buffer), nameB);
    offset += 30+nameB.length+data.length;
  });
  const cdSize = central.reduce((a,b)=>a+b.length,0);
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true); end.setUint16(8,files.length,true); end.setUint16(10,files.length,true);
  end.setUint32(12,cdSize,true); end.setUint32(16,offset,true);
  const all=[...parts,...central,new Uint8Array(end.buffer)];
  const out=new Uint8Array(all.reduce((a,b)=>a+b.length,0)); let p=0;
  all.forEach(b=>{ out.set(b,p); p+=b.length; });
  return out;
}
