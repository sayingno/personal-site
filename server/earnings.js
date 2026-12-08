const endpoint = 'https://earnings-ledger-qtr-74.yangjunhan1.chatgpt.site/api/ledger';
const privateHeaders = {'Cache-Control':'private, no-store','Content-Type':'application/json'};
const error = (status,message) => Response.json({message},{status,headers:privateHeaders});

export async function serveEarnings(request, env) {
  const current = new URL(request.url);
  const target = new URL(endpoint);
  if (!env.EARNINGS_LEDGER_TOKEN) return error(503,'The earnings database connection has not been configured.');
  const headers = {'OAI-Sites-Authorization':'Bearer '+env.EARNINGS_LEDGER_TOKEN};
  const options = {method:request.method,headers,redirect:'error',signal:AbortSignal.timeout(45000)};
  const valid = ticker => typeof ticker==='string' && /^[A-Z0-9][A-Z0-9.-]{0,14}$/i.test(ticker);
  if(request.method==='GET'){
    const ticker=current.searchParams.get('ticker');
    if(ticker!==null){
      if(!valid(ticker))return error(400,'Invalid ticker.');
      target.searchParams.set('ticker',ticker.toUpperCase());
    }
  } else if(request.method==='POST'){
    if(request.headers.get('Origin')!==current.origin)return error(403,'Invalid origin.');
    if(!request.headers.get('Content-Type')?.includes('application/json'))return error(415,'JSON required.');
    const input=await request.json().catch(()=>null);
    if(!input || !['add','refresh','remove'].includes(input.action) || !valid(input.ticker))return error(400,'Invalid ticker or action.');
    headers['Content-Type']='application/json';
    options.body=JSON.stringify({action:input.action,ticker:input.ticker.toUpperCase()});
  }else return error(405,'Method unavailable.');
  try{
    const response=await fetch(target,options);
    if(!response.headers.get('Content-Type')?.includes('application/json'))return error(502,'Could not connect to the earnings database.');
    return new Response(response.body,{status:response.status,headers:privateHeaders});
  }catch{return error(503,'Could not reach the earnings database. Please retry.');}
}
