import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";

function signedOAuthQuery(url: URL): string {
  const names = new Set(["sig", "ba_param", ...url.searchParams.getAll("ba_param")]);
  const signed = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (names.has(key)) signed.append(key, value);
  }
  return signed.toString();
}

function page(title: string, content: string): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font:16px system-ui,sans-serif;max-width:38rem;margin:3rem auto;padding:0 1rem;color:#17202a}label{display:block;margin:.8rem 0}input,select,button{font:inherit;padding:.55rem;width:100%;box-sizing:border-box}button{margin-top:1rem;cursor:pointer}fieldset{border:1px solid #ccd1d1;padding:1rem;margin:1rem 0}#message{white-space:pre-wrap;color:#922b21}</style></head><body>${content}</body></html>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        "referrer-policy": "no-referrer",
        "x-content-type-options": "nosniff",
      },
    },
  );
}

const oauthQueryScript = `function oauthQuery(){const p=new URLSearchParams(location.search);const names=new Set(["sig","ba_param",...p.getAll("ba_param")]);const q=new URLSearchParams();for(const [k,v] of p)if(names.has(k))q.append(k,v);return q.toString()}`;

function loginPage(): Response {
  return page(
    "Sign in to Stockroom",
    `<main><h1>Sign in to Stockroom</h1><p>Sign in or create an account to connect this MCP server.</p><form id="signin"><fieldset><legend>Sign in</legend><label>Email<input name="email" type="email" autocomplete="email" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><button>Sign in</button></fieldset></form><form id="signup"><fieldset><legend>Create an account</legend><label>Name<input name="name" autocomplete="name" required></label><label>Email<input name="email" type="email" autocomplete="email" required></label><label>Password<input name="password" type="password" autocomplete="new-password" minlength="8" required></label><button>Create account</button></fieldset></form><p id="message" role="status"></p></main><script>${oauthQueryScript}
const message=document.querySelector("#message");async function send(path,body){const q=oauthQuery();const response=await fetch("/api/auth/"+path+(q?"?"+q:""),{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw new Error(data.message||"Sign-in failed.");if(data.url){location.assign(data.url);return data}return data}function values(form){return Object.fromEntries(new FormData(form).entries())}document.querySelector("#signin").addEventListener("submit",async e=>{e.preventDefault();message.textContent="";try{await send("sign-in/email",values(e.currentTarget));message.textContent="Signed in. Continue the connection in your MCP client."}catch(error){message.textContent=error.message}});document.querySelector("#signup").addEventListener("submit",async e=>{e.preventDefault();message.textContent="";try{const result=await send("sign-up/email",values(e.currentTarget));if(result.token||document.cookie){await send("oauth2/continue",{created:true,oauth_query:oauthQuery()})}message.textContent="Account created. Continue the connection in your MCP client."}catch(error){message.textContent=error.message}});</script>`,
  );
}

async function consentPage(request: Request, secret: string): Promise<Response> {
  const url = new URL(request.url);
  const query = signedOAuthQuery(url);
  if (!query || !(await verifyOAuthQueryParams(query, secret))) {
    return new Response("Invalid or expired OAuth request.", { status: 400 });
  }

  const clientId = url.searchParams.get("client_id") ?? "Unknown client";
  const requestedScopes = url.searchParams.get("scope") ?? "No scopes requested";
  const redirectUri = url.searchParams.get("redirect_uri") ?? "Not provided";
  return page(
    "Authorize MCP connection",
    `<main><h1>Authorize MCP connection</h1><p><strong>Client ID:</strong> <span id="client"></span></p><p><strong>Requested access:</strong> <span id="scopes"></span></p><p><strong>Return address:</strong> <span id="redirect"></span></p><p>Client names and URLs are supplied by the client and do not prove who operates it.</p><button id="allow">Allow</button><button id="deny">Deny</button><p id="message" role="status"></p></main><script>${oauthQueryScript}
document.querySelector("#client").textContent=${JSON.stringify(clientId)};document.querySelector("#scopes").textContent=${JSON.stringify(requestedScopes)};document.querySelector("#redirect").textContent=${JSON.stringify(redirectUri)};const message=document.querySelector("#message");async function consent(accept){const response=await fetch("/api/auth/oauth2/consent",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({accept,oauth_query:oauthQuery()})});const data=await response.json();if(!response.ok)throw new Error(data.message||"Could not complete consent.");if(data.url)location.assign(data.url)}document.querySelector("#allow").addEventListener("click",()=>consent(true).catch(error=>message.textContent=error.message));document.querySelector("#deny").addEventListener("click",()=>consent(false).catch(error=>message.textContent=error.message));</script>`,
  );
}

function selectCompanyPage(): Response {
  return page(
    "Choose a company",
    `<main><h1>Choose a company</h1><p>Select the company this MCP connection should use.</p><label for="company">Company</label><select id="company" required></select><button id="continue">Continue</button><p id="message" role="status"></p></main><script>${oauthQueryScript}
const select=document.querySelector("#company");const message=document.querySelector("#message");async function load(){const response=await fetch("/api/auth/organization/list",{credentials:"same-origin"});if(!response.ok)throw new Error("Could not load your companies.");const organizations=await response.json();for(const org of organizations){const option=document.createElement("option");option.value=org.id;option.textContent=org.name;select.append(option)}if(organizations.length===0)throw new Error("Your account has no company membership.")}load().catch(error=>message.textContent=error.message);document.querySelector("#continue").addEventListener("click",async()=>{message.textContent="";try{const selected=await fetch("/api/auth/organization/set-active",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({organizationId:select.value})});if(!selected.ok)throw new Error("That company could not be selected.");const response=await fetch("/api/auth/oauth2/continue",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({postLogin:true,oauth_query:oauthQuery()})});const data=await response.json();if(!response.ok)throw new Error(data.message||"Could not continue OAuth.");if(data.url)location.assign(data.url)}catch(error){message.textContent=error.message}});</script>`,
  );
}

export async function handleAuthPage(
  request: Request,
  secret: string,
): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (pathname === "/login") return loginPage();
  if (pathname === "/consent") return consentPage(request, secret);
  if (pathname === "/select-company") return selectCompanyPage();
  return null;
}
