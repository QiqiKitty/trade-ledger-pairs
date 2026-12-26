/* headless 回归：成本口径开关（摊薄 / 毛成本）+ 总盈亏列 + 配对视图成本线 */
const {readFileSync}=require("fs");
const src=readFileSync(__dirname+"/交割单配对工具.html","utf8");
/* 注释里也出现过 "<script>" 字样，必须按「独占一行的标签」定位（兼容 CRLF）*/
const mm=src.match(/<script>\r?\n([\s\S]*?)\r?\n<\/script>/);
if(!mm) throw new Error("找不到 script 块");
const code=mm[1];

/* ---- stub ---- */
function mkEl(tag){
  const el={
    tagName:(tag||"div").toUpperCase(), className:"", textContent:"", innerHTML:"",
    value:"", checked:false, type:"", id:"", disabled:false,
    style:{}, dataset:{}, children:[], offsetWidth:120, offsetHeight:20,
    scrollTop:0, scrollLeft:0, scrollWidth:200, scrollHeight:100,
    width:600, height:300,
    classList:{ _s:new Set(),
      add(...a){a.forEach(x=>this._s.add(x));},
      remove(...a){a.forEach(x=>this._s.delete(x));},
      contains(x){return this._s.has(x);},
      toggle(x,f){ if(f===undefined){ this._s.has(x)?this._s.delete(x):this._s.add(x); } else { f?this._s.add(x):this._s.delete(x); } } },
    _ls:{},
    addEventListener(t,f){ (this._ls[t]=this._ls[t]||[]).push(f); },
    removeEventListener(t,f){ const a=this._ls[t]||[]; this._ls[t]=a.filter(x=>x!==f); },
    /* 真实 DOM 每次重渲染都会重建按钮，监听器只有一份；
       stub 里元素是单例，取最后一次注册的等效 */
    fire(t,ev){ const a=this._ls[t]||[]; if(a.length) a[a.length-1](ev||{stopPropagation(){},target:{classList:{contains:()=>false}}}); },
    appendChild(c){this.children.push(c);return c;}, removeChild(){}, remove(){},
    querySelector(){return mkEl("div");}, querySelectorAll(){return [];},
    getBoundingClientRect(){return {left:0,top:0,right:120,bottom:20,width:120,height:20};},
    getAttribute(k){ return this.dataset[k]===undefined? null : this.dataset[k]; },
    setAttribute(k,v){this.dataset[k]=v;},
    focus(){}, blur(){}, click(){}, insertAdjacentHTML(){}, contains(){return false;},
    closest(){return null;}, scrollIntoView(){}, getContext(){return ctxProxy();},
  };
  return el;
}
function ctxProxy(){
  return new Proxy({},{
    get(t,k){
      if(k==="canvas") return mkEl("canvas");
      if(k==="measureText") return ()=>({width:10});
      if(k==="createLinearGradient"||k==="createRadialGradient") return ()=>({addColorStop(){}});
      if(k==="getImageData") return ()=>({data:new Uint8ClampedArray(4)});
      if(k in t) return t[k];
      if(typeof k==="symbol") return undefined;
      return ()=>{};
    },
    set(t,k,v){ t[k]=v; return true; }
  });
}
const reg=new Map();
const bodyCls=mkEl("div").classList;
global.document={
  getElementById(id){ if(!reg.has(id)){ const e=mkEl("div"); e.id=id; reg.set(id,e); } return reg.get(id); },
  createElement(t){ return mkEl(t); },
  querySelector(){ return mkEl("div"); },
  querySelectorAll(){ return []; },
  body:{ classList:bodyCls, appendChild(){}, style:{} },
  documentElement:{ style:{} },
  addEventListener(){}, removeEventListener(){}, execCommand(){return true;},
};
const mem=new Map();
global.localStorage={ getItem:k=>mem.has(k)?mem.get(k):null, setItem:(k,v)=>mem.set(k,String(v)), removeItem:k=>mem.delete(k) };
global.window={ innerWidth:1440, innerHeight:900, devicePixelRatio:1, addEventListener(){}, removeEventListener(){}, getComputedStyle:()=>({}), open(){}, location:{href:""} };
global.Blob=function(){};
global.URL={ createObjectURL:()=>"blob:x", revokeObjectURL(){} };
global.requestAnimationFrame=f=>setTimeout(f,0);
global.navigator={ userAgent:"node" };
global.confirm=()=>true;      /* 删笔记 / 清空全部的确认框一律通过 */

const TEST=`
return (function(){
  let pass=0, fail=0; const out=[];
  function ok(name,cond,extra){ if(cond){pass++;} else {fail++; out.push("FAIL "+name+(extra!==undefined?(" → "+extra):""));} }
  function eq(name,a,b,eps){ ok(name, Math.abs(a-b)<=(eps===undefined?0.01:eps), "got "+a+" want "+b); }

  /* A 部分配对（剩 600 股）：买 1000@10 费5 + 卖 400@11 费5
     B 全部平仓：买 500@8 费5 + 卖 500@9 费5
     C 摊薄后负成本：买 100@10 费0 + 卖 90@30 费0 → 剩 10 股 */
  records = [
    {i:"r1",d:"20260301",t:"093000",c:"600000",n:"AAA",s:1,q:1000,p:10,a:10000,f:5},
    {i:"r2",d:"20260310",t:"100000",c:"600000",n:"AAA",s:2,q:400, p:11,a:4400, f:5},
    {i:"r3",d:"20260302",t:"093000",c:"000001",n:"BBB",s:1,q:500, p:8, a:4000, f:5},
    {i:"r4",d:"20260312",t:"100000",c:"000001",n:"BBB",s:2,q:500, p:9, a:4500, f:5},
    {i:"r5",d:"20260303",t:"093000",c:"300750",n:"CCC",s:1,q:100, p:10,a:1000, f:0},
    {i:"r6",d:"20260313",t:"100000",c:"300750",n:"CCC",s:2,q:90,  p:30,a:2700, f:0}
  ];
  records.forEach(r=>{ r.sig=sigOf(r); });
  buildRecIds(); rebuild();
  edges=[{b:"r1",s:"r2",q:400},{b:"r3",s:"r4",q:500},{b:"r5",s:"r6",q:90}];
  px={};

  ok("默认 costMix = true（摊薄）", costMix===true);

  /* ---------- 摊薄口径 ---------- */
  let a=codeStats("600000");
  eq("A 持仓 600", a.posQty, 600);
  eq("A 摊薄成本 = 10005-4395", a.posCost, 5610);
  eq("A 摊薄成本价 9.35", a.costPx, 9.35, 0.0001);
  eq("A 浮动 = 6600-5610 = 990（已含已实现）", a.floatPnl, 990);
  eq("A 已实现 393", a.realized, 393);
  eq("A 总盈亏 = 浮动（不叠加已实现）", a.pnlTot, 990);

  let b=codeStats("000001");
  eq("B 全平 持仓 0", b.posQty, 0);
  eq("B 已平仓成本记 0", b.posCost, 0);
  eq("B 已平仓浮动 0", b.floatPnl, 0);
  eq("B 总盈亏 = 已实现 490", b.pnlTot, 490);

  let c=codeStats("300750");
  eq("C 剩 10 股", c.posQty, 10);
  eq("C 负成本价 -170", c.costPx, -170, 0.0001);
  eq("C 浮动 = 300+1700", c.floatPnl, 2000);
  eq("C 已实现 1800", c.realized, 1800);
  eq("C 总盈亏 2000", c.pnlTot, 2000);

  const ovMix=buildOv();
  const pnlOn=ovMix.tot.pnl;
  eq("合计总盈亏 = 市值 − 净投入", pnlOn, 6600+0+300-5610+490+1700, 0.02);
  eq("合计总盈亏 = Σ 行总盈亏", pnlOn, ovMix.rows.reduce((s,r)=>s+r.pnlTot,0), 0.02);

  /* ---------- 毛成本口径 ---------- */
  costMix=false;
  const a2=codeStats("600000");
  eq("A 毛成本 6003", a2.posCost, 6003);
  eq("A 毛成本价 10.005", a2.costPx, 10.005, 0.0001);
  eq("A 毛口径浮动 597", a2.floatPnl, 597);
  eq("A 毛口径总盈亏 = 浮动+已实现", a2.pnlTot, 597+393);
  const b2=codeStats("000001");
  eq("B 毛口径成本 0", b2.posCost, 0);
  eq("B 毛口径总盈亏 = 已实现", b2.pnlTot, 490);
  const ovGross=buildOv();
  eq("两种口径总盈亏数值一致（关键不变量）", ovGross.tot.pnl, pnlOn, 0.02);

  /* ---------- 渲染 ---------- */
  costMix=true; renderOverview();
  let html=document.getElementById("ovWrap").innerHTML;
  ok("表头写「摊薄成本」", html.indexOf("摊薄成本")>=0);
  ok("总览四张盈亏卡按 总/浮动/当日/已实现 排列",
     html.indexOf("总盈亏")>=0 &&
     html.indexOf("总盈亏")<html.indexOf("浮动盈亏") &&
     html.indexOf("浮动盈亏")<html.indexOf("当日盈亏") &&
     html.indexOf("当日盈亏")<html.indexOf("已实现盈亏"));
  ok("明细说明含摊薄提示", html.indexOf("成本价 = 摊薄净成本")>=0);
  ok("总览页已无旧开关", html.indexOf("btnPnlMix")<0);
  ok("负成本标黄", html.indexOf('class="yl" title="负成本')>=0);
  const thCount=(html.split("<thead>")[1].split("</thead>")[0].split("<th").length-1);
  ok("表头 16 列", thCount===16, thCount);
  const tbody=html.split("<tbody>")[1].split("</tbody>")[0];
  const rc1=(tbody.split("</tr>")[0].split("<td").length-1);
  ok("数据行 16 格", rc1===16, rc1);
  const foot=html.split("<tfoot>")[1].split("</tfoot>")[0];
  ok("合计行 16 格", (foot.split("<td").length-1)===16);

  costMix=false; renderOverview();
  html=document.getElementById("ovWrap").innerHTML;
  ok("毛口径表头写回「成本价」", html.indexOf("摊薄成本")<0);
  ok("毛口径明细说明", html.indexOf("剩余买入原价")>=0);

  /* ---------- 配对视图成本线 ---------- */
  costMix=true; curCode="600000"; layout();
  let mk=(pts._marks||[]).filter(m=>m.kind==="cost")[0];
  ok("摊薄：成本线画在 9.35", !!mk && Math.abs(mk.p-9.35)<0.001, mk&&mk.p);
  costMix=false; layout();
  mk=(pts._marks||[]).filter(m=>m.kind==="cost")[0];
  ok("毛口径：成本线画在 10.005", !!mk && Math.abs(mk.p-10.005)<0.001, mk&&mk.p);
  costMix=true; curCode="300750"; layout();
  mk=(pts._marks||[]).filter(m=>m.kind==="cost")[0];
  ok("负成本也画线", !!mk, "no mark");
  ok("负成本标签带负号", !!mk && mk.lbl.indexOf("-170")>=0, mk&&mk.lbl);

  /* ---------- 顶栏开关：端到端 ---------- */
  costMix=true; refreshCostMixBtn();
  const btn=document.getElementById("btnCostMix");
  ok("开关默认 on", btn.classList.contains("on"));
  btn.fire("click");
  ok("点一下 → 毛成本", costMix===false, costMix);
  ok("图标同步 off", !btn.classList.contains("on"));
  btn.fire("click");
  ok("再点 → 摊薄", costMix===true, costMix);

  /* ---------- CSV ---------- */
  let csv=null;
  download=function(name,text){ csv=text; };
  costMix=true; ovExportCsv();
  const NL=String.fromCharCode(13,10), BOM=String.fromCharCode(65279);
  let lines=csv.replace(new RegExp(BOM),"").split(NL);
  const head=lines[0].split(",");
  ok("CSV 25 列", head.length===25, head.length);
  ok("CSV 有总盈亏列", head.indexOf("总盈亏")===12, head.indexOf("总盈亏"));
  ok("CSV 成本价在第 6 列", head.indexOf("成本价")===5, head.indexOf("成本价"));
  const rowA=lines.filter(l=>l.indexOf("600000")===0)[0].split(",");
  eq("CSV 摊薄成本价 9.35", +rowA[5], 9.35, 0.0001);
  const totLine=lines[lines.length-1].split(",");
  eq("CSV 合计总盈亏 = 不变量的值", +totLine[12], pnlOn, 0.02);
  costMix=false; ovExportCsv();
  lines=csv.replace(new RegExp(BOM),"").split(NL);
  const rowA2=lines.filter(l=>l.indexOf("600000")===0)[0].split(",");
  eq("CSV 毛口径成本价 10.005", +rowA2[5], 10.005, 0.0001);

  /* ---------- 持久化 ---------- */
  costMix=false; persist();
  const raw=JSON.parse(localStorage.getItem("trade_ledger_v1"));
  ok("persist 存 costMix=false", raw.costMix===false, raw.costMix);
  costMix=true; loadStore();
  ok("loadStore 回读 false", costMix===false);
  const old={version:1,records:raw.records,edges:raw.edges,pnlMix:false};
  localStorage.setItem("trade_ledger_v1",JSON.stringify(old));
  costMix=true; loadStore();
  ok("老存档 pnlMix 字段被沿用", costMix===false);
  const older={version:1,records:raw.records,edges:raw.edges};
  localStorage.setItem("trade_ledger_v1",JSON.stringify(older));
  costMix=true; loadStore();
  ok("存档没这个字段时保持当前值（不被写成 undefined）", costMix===true, costMix);

  /* ---------- 冒烟 ---------- */
  try{ setView("ov"); ok("setView ov", document.body.classList.contains("ovMode")); }catch(e){ ok("setView ov",false,e.message); }
  try{ renderCalendar(); ok("日历可渲染", String(document.getElementById("calWrap").innerHTML).length>0); }catch(e){ ok("日历可渲染",false,e.message); }
  try{ const cv=buildCurves(); ok("曲线有数据", !!cv && cv.days.length>0);
       eq("曲线末点累计已实现 = 已实现合计", cv.cumReal[cv.cumReal.length-1], buildOv().tot.realized, 0.02); }
  catch(e){ ok("曲线有数据",false,e.message); }
  try{ renderOverview(); const h=document.getElementById("ovWrap").innerHTML;
       ok("渲染无 NaN", h.indexOf("NaN")<0); ok("饼图仍在", h.indexOf("板块仓位占比")>=0); }
  catch(e){ ok("总览二次渲染",false,e.message); }

  /* ---------- 当日盈亏 ---------- */
  qt={}; px={};
  eq("无行情、今日无成交 → 当日盈亏 0",
     r2(buildOv().tot.pnl-prevCloseNet()), 0, 0.02);
  qt={"600000":{p:12,yc:10,ts:ymdNow()+"150000",pct:20}};
  eq("有今日行情 → 持仓×(现价−昨收) = 600×2",
     r2(buildOv().tot.pnl-prevCloseNet()), 1200, 0.02);
  qt={}; px={};

  /* ---------- 证券名称自绘下拉 ---------- */
  $("fName").value=""; nameFilter=false;
  nameOpenPanel(false);
  ok("名称下拉可打开且有候选", nameOpen===true &&
     String(document.getElementById("namePanel").innerHTML).indexOf("AAA")>=0);
  $("fName").value="B"; nameFilter=true; nameIdx=-1; renderNamePanel();
  const npHtml=String(document.getElementById("namePanel").innerHTML);
  ok("名称下拉按输入过滤", npHtml.indexOf("BBB")>=0 && npHtml.indexOf("AAA")<0, npHtml.slice(0,120));
  namePick(0);
  ok("选中候选回填名称", $("fName").value==="BBB", $("fName").value);
  ok("选中候选同步代码", $("fCode").value==="000001", $("fCode").value);
  ok("选中后关闭面板", nameOpen===false);
  /* 下拉按钮：按下即开合，不依赖 click（输入框聚焦时也能点开） */
  const btnNameEl=$("btnNameList");
  const mdEv=()=>({preventDefault(){},stopPropagation(){}});
  nameClose();
  btnNameEl.fire("mousedown",mdEv());
  ok("按下▾按钮打开候选面板", nameOpen===true);
  btnNameEl.fire("mousedown",mdEv());
  ok("再按▾按钮关闭候选面板", nameOpen===false);
  btnNameEl.fire("click",{detail:0,stopPropagation(){}});
  ok("键盘触发▾按钮打开候选面板", nameOpen===true);
  btnNameEl.fire("click",{detail:1,stopPropagation(){}});
  ok("鼠标click不重复开合（已由mousedown处理）", nameOpen===true);
  nameClose();

  /* ---------- 底部「使用提示」：收起 / 展开 ---------- */
  const footEl=document.getElementById("foot");
  const ftSum=document.getElementById("ftSum");
  const ftChev=document.getElementById("ftChev");
  const ftHead=document.getElementById("ftHead");

  ok("默认收起 footOpen=false", footOpen===false, footOpen);
  refreshFoot();
  ok("收起态无 open 类", !footEl.classList.contains("open"));
  ok("收起态显示视图摘要", String(ftSum.textContent).length>0, ftSum.textContent);
  ok("收起态按钮写「展开」", String(ftChev.textContent).indexOf("展开")>=0, ftChev.textContent);

  setView("ov");
  ok("总览摘要含「表头排序」", String(ftSum.textContent).indexOf("表头排序")>=0, ftSum.textContent);
  setView("cal");
  ok("日历摘要含「当日笔记」", String(ftSum.textContent).indexOf("当日笔记")>=0, ftSum.textContent);
  setView("match");
  ok("配对摘要含「配对」", String(ftSum.textContent).indexOf("配对")>=0, ftSum.textContent);

  ftHead.fire("click");
  ok("点 head → 展开", footOpen===true, footOpen);
  ok("展开后加 open 类", footEl.classList.contains("open"));
  ok("展开后摘要清空", String(ftSum.textContent)==="", ftSum.textContent);
  ok("展开后按钮写「收起」", String(ftChev.textContent).indexOf("收起")>=0, ftChev.textContent);
  ok("展开状态已持久化", JSON.parse(localStorage.getItem("trade_ledger_v1")).footOpen===true);

  setView("ov");
  ok("切视图不改变展开状态", footOpen===true && footEl.classList.contains("open"));
  setView("cal");
  ok("切日历仍保持展开", footOpen===true && footEl.classList.contains("open"));
  setView("match");

  ftHead.fire("click");
  ok("再点 head → 收起", footOpen===false && !footEl.classList.contains("open"));
  ok("收起后摘要回来", String(ftSum.textContent).length>0);

  /* 老存档（无 footOpen 字段）→ 默认收起 */
  footOpen=true; persist();
  const st=JSON.parse(localStorage.getItem("trade_ledger_v1")); delete st.footOpen;
  localStorage.setItem("trade_ledger_v1", JSON.stringify(st));
  footOpen=false; loadStore();
  ok("老存档无 footOpen → 默认收起", footOpen===false, footOpen);

  /* ---------- 日历「当日笔记」 ---------- */
  ok("笔记初始为空", Object.keys(dayNotes).length===0, JSON.stringify(dayNotes));
  ok("cleanNotes 过滤非法 key 与空值",
     Object.keys(cleanNotes({"2026030x":"a","20260301":"  b  ","20260302":"   ","x":"y"})).length===1);
  ok("cleanNotes 去首尾空白", cleanNotes({"20260301":"  b  "})["20260301"]==="b");
  eq("cleanNotes 超长截断到 2000", cleanNotes({"20260301":"x".repeat(3000)})["20260301"].length, 2000, 0);

  calMonth="202603"; calSel=""; renderCalendar();
  let ch2=document.getElementById("calWrap").innerHTML;
  ok("非补位格都带 data-d（没成交也能点）", (ch2.split('data-d="').length-1)>=28, ch2.split('data-d="').length-1);
  ok("未选中日不渲染笔记框", ch2.indexOf('id="dayNote"')<0);

  calSel="20260305"; renderCalendar();          /* 3/5 没有成交 */
  ch2=document.getElementById("calWrap").innerHTML;
  ok("无成交日也能出笔记框", ch2.indexOf('id="dayNote"')>=0);
  ok("无成交日提示可写笔记", ch2.indexOf("这一天没有成交记录")>=0);

  const nta=document.getElementById("dayNote");
  nta.value="开盘观察，明天若跌破 12.3 减半";
  nta.fire("blur");                             /* 失焦立即保存 */
  ok("失焦后写入 dayNotes", dayNotes["20260305"]==="开盘观察，明天若跌破 12.3 减半", dayNotes["20260305"]);
  ok("笔记写入 localStorage", (JSON.parse(localStorage.getItem("trade_ledger_v1")).notes||{})["20260305"]!=null);

  renderCalendar();
  ch2=document.getElementById("calWrap").innerHTML;
  ok("格子加 note 类", ch2.indexOf("calCell note")>=0, "idx="+ch2.indexOf("calCell note")+" len="+ch2.length+" notes="+JSON.stringify(dayNotes)+" calSel="+calSel);
  ok("格子出现 ✎ 标记", ch2.indexOf('class="nMark"')>=0);
  ok("无成交日的笔记摘要进格子", ch2.indexOf('<span class="nk">')>=0);
  ok("顶部统计显示笔记天数", ch2.indexOf("笔记 1 天")>=0, ch2.slice(0,500));

  /* ---------- 笔记预览：有成交的日子也要显示 ---------- */
  /* 从渲染出的 HTML 里抠出某一天的整个格子（data-d 在格子开标签上，foot 是 calFoot 不冲突） */
  const cellOf=(html,d)=>{
    const k='data-d="'+d+'"';
    const i=html.indexOf(k); if(i<0) return "";
    const s=html.lastIndexOf("<div", i);
    const e=html.indexOf('<div class="calCell', i);
    return html.slice(s, e<0? html.length : e);
  };
  dayNotes["20260310"]="卖出 400 股落袋，明天看能否站上 11.5";   /* 3/10 是卖出日，有成交 */
  renderCalendar();
  const ch3=document.getElementById("calWrap").innerHTML;
  const c310=cellOf(ch3,"20260310");
  ok("有成交的格子也渲染笔记预览", c310.indexOf('class="nk"')>=0, c310.slice(0,220));
  ok("预览里带笔记正文", c310.indexOf("落袋")>=0);
  ok("预览放在底部区 .calFoot 内", /<div class="calFoot">[^]*class="nk"/.test(c310), c310.slice(0,200));
  const tipAttr=(c310.match(/data-tip="([^"]*)"/)||[])[1]||"";
  ok("格子带 data-tip 且不含笔记正文", tipAttr.length>0 && tipAttr.indexOf("落袋")<0, tipAttr);
  ok("有盈亏的格子带 haspnl（预览压 1 行）", c310.slice(0,c310.indexOf(">")).indexOf("haspnl")>=0, c310.slice(0,90));

  const c305b=cellOf(ch3,"20260305");
  ok("无成交日的预览仍在", c305b.indexOf('class="nk"')>=0, c305b.slice(0,160));
  ok("无盈亏的格子不带 haspnl", c305b.indexOf("haspnl")<0);
  ok("无成交日 data-tip 为空串（无成交摘要）", c305b.indexOf('data-tip=""')>=0, (c305b.match(/data-tip="[^"]*"/)||[""])[0]);
  const c306=cellOf(ch3,"20260306");
  ok("没有笔记的格子不出预览", c306.length>0 && c306.indexOf('class="nk"')<0, c306.slice(0,120));

  /* 补位格（上/下月的日子）即使有笔记也不显示 */
  dayNotes["20260223"]="补位格的笔记不该出现";
  renderCalendar();
  ok("补位格不渲染笔记", document.getElementById("calWrap").innerHTML.indexOf("补位格的笔记不该出现")<0);

  /* 预览文本必须转义，不能把笔记当 HTML 执行 */
  dayNotes["20260307"]='<b>x</b> & "y"';
  renderCalendar();
  const c307=cellOf(document.getElementById("calWrap").innerHTML,"20260307");
  ok("预览已 HTML 转义", c307.indexOf("&lt;b&gt;")>=0 && c307.indexOf("<b>x")<0, c307.slice(0,180));

  nta.value="改过的内容";
  nta.fire("input");
  ok("input 后挂上防抖定时器", noteTimer!==null);
  clearTimeout(noteTimer); noteTimer=null;

  calSel="20260305"; renderCalendar();
  ok("回填笔记到 textarea",
     document.getElementById("calWrap").innerHTML.indexOf("开盘观察，明天若跌破 12.3 减半</textarea>")>=0);
  ok("有笔记时出现清空按钮", document.getElementById("calWrap").innerHTML.indexOf('id="btnDnClear"')>=0);

  document.getElementById("btnDnClear").fire("click");
  ok("清空本日笔记", dayNotes["20260305"]===undefined, JSON.stringify(dayNotes));

  /* 持久化往返 + 脏数据过滤 */
  dayNotes={"20260305":"状态：空仓观望","20260401":"计划：等回踩"};
  persist();
  dayNotes={}; loadStore();
  ok("loadStore 恢复全部笔记", dayNotes["20260305"]==="状态：空仓观望" && dayNotes["20260401"]==="计划：等回踩",
     JSON.stringify(dayNotes));

  const st3=JSON.parse(localStorage.getItem("trade_ledger_v1"));
  st3.notes={"bad":"x","20260305":"   "};
  localStorage.setItem("trade_ledger_v1", JSON.stringify(st3));
  dayNotes={}; loadStore();
  ok("脏笔记被过滤干净", Object.keys(dayNotes).length===0, JSON.stringify(dayNotes));

  /* 备份 JSON 带 notes */
  const _dl=download; let cap=null;
  download=(n,c)=>{ cap=c; };
  dayNotes={"20260305":"备份测试"};
  document.getElementById("btnExportJson").fire("click");
  ok("备份 JSON 含 notes", !!cap && cap.indexOf('"notes"')>=0 && cap.indexOf("备份测试")>=0);
  download=_dl;

  /* 导入 JSON 恢复笔记 */
  dayNotes={};
  doImportText(JSON.stringify({records:records, edges:edges, notes:{"20260401":"导入的笔记"}}), true, false);
  ok("导入 JSON 合并笔记", dayNotes["20260401"]==="导入的笔记", Object.keys(dayNotes).join(","));

  /* 笔记月也出现在月份快捷跳转里 */
  dayNotes={"20270101":"未来计划"};
  ok("笔记月进 calActiveMonths", calActiveMonths().indexOf("202701")>=0, calActiveMonths().join(","));
  dayNotes={};

  /* 没有流水也能进日历写计划 */
  const bakRec=records, bakEdges=edges;
  records=[]; edges=[]; rebuild(); calMonth=""; calSel=""; renderCalendar();
  ok("空库也能渲染日历", document.getElementById("calWrap").innerHTML.indexOf("calGrid")>=0);
  records=bakRec; edges=bakEdges; rebuild(); calMonth="202603";

  return {pass:pass,fail:fail,out:out};
})()
`;
let r;
try{
  r=new Function(code+"\n"+TEST)();
}catch(e){
  console.log("EXCEPTION: "+e.message+"\n"+(e.stack||"").split("\n").slice(0,5).join("\n"));
  process.exit(1);
}
console.log((r.fail? "❌" : "✅")+" pass="+r.pass+" fail="+r.fail);
r.out.forEach(x=>console.log("  "+x));

/* ---- 源码结构检查（src 只在外部作用域可见）---- */
const ftBody=src.slice(src.indexOf('id="ftBody"'), src.indexOf("</footer>"));
const srcChecks=[
  ["HTML 有 #ftHead", src.indexOf('id="ftHead"')>=0],
  ["HTML 有 #ftBody", src.indexOf('id="ftBody"')>=0],
  ["正文在 .ftBody 内且含 11 条提示", ftBody.split("\n").filter(l=>l.trim().indexOf("<b>")===0).length===11],
  ["CSS 收起态隐藏正文", /\.ftBody\{display:none/.test(src)],
  ["CSS 展开态显示正文", /footer\.open \.ftBody\{display:block/.test(src)],
  ["正文限高 + 内部滚动", /\.ftBody\{[^}]*max-height:min\(46vh,340px\)[^}]*overflow-y:auto/.test(src)],
  ["footer 不再吃全局 padding", !/footer\{padding:/.test(src)],
  /* 日历格笔记预览：密度、高度、靠底 */
  ["CSS 预览默认 2 行", /\.calCell \.nk\{[^}]*-webkit-line-clamp:2/.test(src)],
  ["CSS 有盈亏行时压成 1 行", /\.calCell\.haspnl \.nk\{-webkit-line-clamp:1;\}/.test(src)],
  ["CSS 笔记格子加高到 102px", /\.calCell\.note\{min-height:102px;\}/.test(src)],
  ["CSS 底部区承担 auto 靠底", /\.calCell \.calFoot\{margin-top:auto/.test(src)],
  ["CSS .pnl 不再各自 auto（避免两个 auto 分空间）", !/\.calCell \.pnl\{[^}]*margin-top:auto/.test(src)],
  ["CSS 预览保留笔记换行", /\.calCell \.nk\{[^}]*white-space:pre-line/.test(src)],
  ["页脚说明提到笔记预览", ftBody.indexOf("笔记预览")>=0],
];
let sf=0;
srcChecks.forEach(([n,c])=>{ if(!c){ sf++; console.log("  FAIL "+n); } });
console.log((sf? "❌" : "✅")+" 结构检查 pass="+(srcChecks.length-sf)+" fail="+sf);

process.exit((r.fail||sf)?1:0);
