import {createRoot} from 'react-dom/client';
import {useEffect,useRef,useState} from 'react';


type Quarter={end:string;fy:number;q:number;filed:string;accn:string;eps:number|null;revenue:number|null;epsBasis:string;derivedRevenue:boolean;priorEps:number|null;priorRevenue:number|null};
type Company={ticker:string;name:string;cik:string;checked:string|null;error:string|null;history:Quarter[]};
type Metric='revenue'|'eps';
type Tracked={ticker:string;name:string};
const money=(v:number|null,k:Metric)=>v==null?'—':k==='eps'?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:2}).format(v):new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',notation:'compact',maximumFractionDigits:2}).format(v);
const date=(s:string)=>new Date(s.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-US',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const quarter=(r:Quarter)=>'Q'+r.q+' FY'+r.fy;
function growth(row:Quarter,rows:Quarter[],k:Metric){
  const prior=rows.find(r=>r.fy===row.fy-1 && r.q===row.q);
  const base=k==='eps'?row.priorEps:(row.priorRevenue??prior?.revenue);
  if(base==null||row[k]==null)return '—';
  if(base<=0)return 'N/M';
  const p=100*(row[k]-base)/base;return (p>0?'+':'')+p.toFixed(1)+'%';
}
const tone=(v:string)=>v.startsWith('+')?'up':v.startsWith('-')?'down':'';
function api():Promise<Tracked[]>;
function api(action:string|undefined,ticker:string):Promise<Company|null>;
async function api(action?:string,ticker?:string){
  const path='/api/earnings-ledger'+(!action&&ticker?'?ticker='+encodeURIComponent(ticker):'');
  const res=await fetch(path,action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,ticker})}:{cache:'no-store'});
  const body=await res.json();if(!res.ok)throw Error((body as {message?:string})?.message||'Unable to load earnings.');return body as Tracked[]|Company|null;
}
function Trend({rows}:{rows:Quarter[]}) {
  const [metric,setMetric]=useState<Metric>('revenue'),[n,setN]=useState(8),[focus,setFocus]=useState<string|null>(null);
  const points=rows.slice(0,n).reverse(), vals=points.map(r=>r[metric]??0);
  const peak=Math.max(0,...vals),low=Math.min(0,...vals),spread=(peak-low)||1;
  const baseline=86*(-low)/spread;
  const active=points.find(r=>r.end===focus);
  return <section className="panel trend"><div className="section-head"><div><h2>Quarterly trend</h2><p>{active?quarter(active)+'  ·  '+money(active[metric],metric):'Fiscal quarters · USD'}</p></div>
    <div className="controls"><div className="switch">{(['revenue','eps'] as const).map(k=><button key={k} aria-pressed={metric===k} onClick={()=>setMetric(k)}>{k==='eps'?'EPS':'Revenue'}</button>)}</div>
    <select aria-label="Chart history length" value={n} onChange={e=>setN(+e.target.value)}><option value={8}>8 quarters</option><option value={12}>12 quarters</option></select></div></div>
    <div className="chart-wrap"><div className="axis"><span>{money(peak,metric)}</span><span>{money(low+(peak-low)/2,metric)}</span><span>{money(low,metric)}</span></div>
    <div className="plot"><div className="gridlines"/><div className="baseline" style={{bottom:(7+baseline)+'%'}}/>{points.map((r,i)=>{
      const v=r[metric];const positive=(v??0)>=0;
      return <button key={r.end} className={'column '+(i===points.length-1?'latest ':'')+(focus===r.end?'hot':'')} onMouseEnter={()=>setFocus(r.end)} onMouseLeave={()=>setFocus(null)} onFocus={()=>setFocus(r.end)} onBlur={()=>setFocus(null)} onClick={()=>setFocus(r.end)} aria-label={quarter(r)+' '+metric+' '+money(v,metric)}>
        {v==null?<span className="missing" style={{bottom:(7+baseline)+'%'}}>–</span>:<span className={'bar '+(positive?'':'negative')} style={{height:Math.max(.8,86*Math.abs(v)/spread)+'%',bottom:(7+baseline+(positive?0:86*v/spread))+'%'}}/>}
        <span className="xlabel">Q{r.q}<small>’{String(r.fy).slice(-2)}</small></span></button>})}</div></div>
    </section>
}
export default function Dashboard(){
  const [company,setCompany]=useState<Company|null>(null),[list,setList]=useState<Tracked[]>([]),[input,setInput]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState(''),[all,setAll]=useState(false);
  const generation=useRef(0);
  useEffect(()=>{const version=++generation.current;async function boot(){try{const items=await api();const preferred=localStorage.getItem('ledger-symbol');const sym=items.find((s:Tracked)=>s.ticker===preferred)?.ticker||items[0]?.ticker;const value=sym?await api(undefined,sym):null;if(generation.current===version){setList(items);setCompany(value)}}catch(e){if(generation.current===version)setError(e instanceof Error?e.message:'Unable to load earnings.')}}boot();return()=>{generation.current++}},[]);
  async function act(action:string,symbol:string){
    if(!symbol.trim()||busy)return;const version=++generation.current;setBusy(action);setError('');
    try{let value=await api(action==='open'?undefined:action,symbol);
      const items=await api();if(action==='remove')value=items[0]?await api(undefined,items[0].ticker):null;
      if(version!==generation.current)return;setList(items);setCompany(value);setAll(false);if(value)localStorage.setItem('ledger-symbol',value.ticker);if(action==='add')setInput('');
    }catch(e){setError(e instanceof Error?e.message:'Unable to load earnings.')}finally{if(version===generation.current)setBusy('')}
  }
  const rows=company?.history??[],latest=rows[0];
  const filedUrl=(accn:string)=>'https://www.sec.gov/Archives/edgar/data/'+Number(company?.cik)+'/'+accn.replaceAll('-','')+'/'+accn+'-index.htm';
  return <><header><div className="top"><span className="wordmark"><img src="/earnings/icon.svg" alt="" width="31" height="31"/>Earnings Ledger</span><a className="home-link" href="/">Jiawei Fu · Home</a></div></header>
  <main><div className="page-head"><div><h1>Earnings dashboard</h1><p>Reported earnings and revenue across fiscal quarters.</p></div>
  <form onSubmit={e=>{e.preventDefault();act('add',input)}}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10" cy="10" r="6.8"/><path d="m15 15 6 6"/></svg><input aria-label="Stock ticker" placeholder="Enter a ticker" maxLength={15} value={input} onChange={e=>setInput(e.target.value.toUpperCase())}/><button disabled={!!busy||!input.trim()}>{busy==='add'?'Loading…':'Look up'}</button></form></div>
  <nav aria-label="Tracked tickers"><b>Watchlist</b><div className="tickers">{list.map(t=><button disabled={!!busy} key={t.ticker} aria-pressed={company?.ticker===t.ticker} onClick={()=>act('open',t.ticker)}>{t.ticker}</button>)}{!list.length&&<span className="muted">Search a ticker to track it.</span>}</div></nav>
  {error&&<p className="notice" role="alert">{error} <a href="/">Homepage</a> · <a href="https://earnings-ledger-qtr-74.yangjunhan1.chatgpt.site">Open private Earnings Ledger</a></p>}
  {company&&<><div className="company-head"><div className="company-name"><h2>{company.name}</h2><span className="symbol">{company.ticker}</span></div><button className="textbtn" disabled={!!busy} onClick={()=>act('refresh',company.ticker)}><span aria-hidden="true">⟳</span> {busy==='refresh'?'Checking…':'Refresh'}</button></div>
  {company.error&&<p className="notice" role="status">{company.error}</p>}
  {latest?<><div className="cards">
    <div className="card period"><span>Latest fiscal quarter</span><strong>Q{latest.q} <small>FY{latest.fy}</small></strong><p>Ended {date(latest.end)}</p></div>
    {(['revenue','eps'] as const).map(k=>{const g=growth(latest,rows,k);return <div className="card" key={k}><span>{k==='eps'?'Diluted EPS':'Revenue'}</span><strong>{money(latest[k],k)}</strong><p><em className={tone(g)}>{g}</em> year over year</p></div>})}</div>
    <Trend key={company.ticker} rows={rows}/>
    <section className="panel history"><div className="section-head"><div><h2>Earnings history</h2><p>{rows.length} available fiscal quarters</p></div><span className="source-tag">SEC EDGAR</span></div>
    <div className="scroll"><table><thead><tr><th>Fiscal quarter</th><th>Period ended</th><th>Diluted EPS</th><th>EPS YoY</th><th>Revenue</th><th>Revenue YoY</th><th>SEC filing</th></tr></thead><tbody>{(all?rows:rows.slice(0,8)).map(r=><tr key={r.end}><th>{quarter(r)}</th><td>{date(r.end)}</td><td>{money(r.eps,'eps')}{r.eps!=null&&r.epsBasis==='continuing'&&<sup title="Continuing operations">†</sup>}</td><td className={tone(growth(r,rows,'eps'))}>{growth(r,rows,'eps')}</td><td>{money(r.revenue,'revenue')}{r.derivedRevenue&&<sup title="Fiscal year less the first nine months">*</sup>}</td><td className={tone(growth(r,rows,'revenue'))}>{growth(r,rows,'revenue')}</td><td><a href={filedUrl(r.accn)} target="_blank" rel="noreferrer">{date(r.filed)}</a></td></tr>)}</tbody></table></div>
    {rows.length>8&&<button className="more" onClick={()=>setAll(!all)}>{all?'Show latest 8 quarters':'Show all '+rows.length+' quarters'}</button>}</section>
    </>:<div className="empty">No quarterly figures are available yet.</div>}
    <div className="foot"><div><p>{company.checked?'Last checked '+new Date(company.checked).toLocaleString():'Awaiting source data'}</p><details><summary>Data and calculations</summary><p>US GAAP figures in USD, as originally filed. † denotes diluted EPS from continuing operations. * denotes annual revenue less the first nine months. A dash marks an unavailable figure. Fiscal Q4 EPS is shown only when reported for the quarter.</p><p>YoY compares the same fiscal quarter a year earlier. EPS uses the comparative figure in the same filing to account for splits. N/M indicates a zero or negative comparison base. Historical EPS levels retain their filing-date share basis. SEC filing dates may follow earnings announcements.</p></details></div><button className="remove" disabled={!!busy} onClick={()=>act('remove',company.ticker)}>Untrack {company.ticker}</button></div></>}
  {!company&&!error&&<section className="empty"><h2>Find a company’s earnings</h2><p>Enter a US stock ticker above to load its filing history and add it to your watchlist.</p></section>}
  </main></>
}

createRoot(document.getElementById('ledger')!).render(<Dashboard/>);
