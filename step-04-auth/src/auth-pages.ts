import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";

function signedOAuthQuery(url: URL): string {
  const names = new Set(["sig", "ba_param", ...url.searchParams.getAll("ba_param")]);
  const signed = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (names.has(key)) signed.append(key, value);
  }
  return signed.toString();
}

function page(title: string, content: string, bodyClass = ""): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${title}</title><style>
      body{font:16px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;max-width:38rem;margin:3rem auto;padding:0 1rem;color:#17202a}
      label{display:block;margin:.8rem 0}input,select,button{font:inherit;padding:.55rem;width:100%;box-sizing:border-box}button{margin-top:1rem;cursor:pointer}fieldset{border:1px solid #ccd1d1;padding:1rem;margin:1rem 0}#message{white-space:pre-wrap;color:#922b21}
      .auth-page{--ink:#172b36;--muted:#647681;--line:#dce5e8;--brand:#147d75;--brand-dark:#0d665f;--error:#a12f39;min-height:100vh;max-width:none;margin:0;padding:32px 20px;display:grid;place-items:center;background:radial-gradient(ellipse at 15% 10%,#e3f2ef 0,transparent 42%),radial-gradient(ellipse at 88% 92%,#e7eef8 0,transparent 38%),#f5f8f8;color:var(--ink)}
      .auth-page *{box-sizing:border-box}.auth-shell{width:min(100%,440px)}.auth-brand{display:flex;align-items:center;justify-content:center;gap:10px;margin:0 0 22px;font-size:17px;font-weight:700;letter-spacing:-.02em}.brand-mark{display:grid;width:34px;height:34px;place-items:center;border-radius:11px;background:var(--brand);color:#fff;font-size:18px}.auth-card{padding:clamp(24px,6vw,36px);border:1px solid #e5ebec;border-radius:22px;background:rgba(255,255,255,.94);box-shadow:0 18px 55px rgba(31,61,68,.1)}.auth-heading{text-align:center;margin-bottom:25px}.auth-heading h1{margin:0 0 7px;font-size:clamp(25px,6vw,30px);line-height:1.2;letter-spacing:-.04em}.auth-heading p{margin:0;color:var(--muted);font-size:14px}.auth-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;margin-bottom:23px;border-radius:12px;background:#f0f4f4}.auth-tab{min-height:42px;margin:0;padding:9px 12px;border:0;border-radius:9px;background:transparent;color:var(--muted);font-weight:600}.auth-tab[aria-selected="true"]{background:#fff;color:var(--ink);box-shadow:0 1px 4px rgba(26,51,58,.12)}.auth-form[hidden]{display:none}.auth-field{margin:0 0 17px}.auth-field label{margin:0 0 7px;font-size:13px;font-weight:650}.auth-input-wrap{position:relative}.auth-input{height:48px;margin:0;padding:0 13px;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--ink);outline:none;transition:border-color .15s,box-shadow .15s}.auth-input:focus{border-color:var(--brand);box-shadow:0 0 0 3px rgba(20,125,117,.14)}.auth-input::placeholder{color:#9aa9ae}.auth-input.has-toggle{padding-right:68px}.password-toggle{position:absolute;top:50%;right:10px;width:auto;margin:0;padding:5px 4px;transform:translateY(-50%);border:0;background:transparent;color:var(--brand-dark);font-size:12px;font-weight:650}.password-toggle:hover{text-decoration:underline}.password-toggle:focus-visible,.auth-tab:focus-visible,.auth-submit:focus-visible{outline:3px solid rgba(20,125,117,.3);outline-offset:2px}.auth-submit{min-height:49px;margin:5px 0 0;padding:12px 16px;border:0;border-radius:11px;background:var(--brand);color:#fff;font-weight:700;transition:background .15s,transform .15s}.auth-submit:hover:not(:disabled){background:var(--brand-dark);transform:translateY(-1px)}.auth-submit:disabled{cursor:wait;opacity:.68}.auth-message{min-height:24px;margin:14px 0 0;color:var(--error);font-size:13px}.auth-message:empty{min-height:0;margin-top:0}.auth-message[data-state="success"]{color:var(--brand-dark)}.auth-footnote{margin:20px 0 0;text-align:center;color:var(--muted);font-size:12px}.auth-page a{color:var(--brand-dark)}@media(max-width:480px){.auth-page{padding:22px 14px}.auth-brand{margin-bottom:16px}.auth-card{border-radius:18px;box-shadow:0 12px 36px rgba(31,61,68,.09)}}@media(prefers-reduced-motion:reduce){.auth-page *{scroll-behavior:auto!important;transition:none!important}}
    </style></head><body class="${bodyClass}">${content}</body></html>`,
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
    `<main class="auth-shell">
      <div class="auth-brand" aria-label="Stockroom"><span class="brand-mark" aria-hidden="true">S</span><span>Stockroom</span></div>
      <section class="auth-card" aria-labelledby="auth-title">
        <header class="auth-heading"><h1 id="auth-title">Welcome to Stockroom</h1><p>Sign in to continue to your workspace.</p></header>
        <div class="auth-tabs" role="tablist" aria-label="Account access">
          <button class="auth-tab" id="signin-tab" type="button" role="tab" aria-selected="true" aria-controls="signin">Sign in</button>
          <button class="auth-tab" id="signup-tab" type="button" role="tab" aria-selected="false" aria-controls="signup" tabindex="-1">Create account</button>
        </div>
        <form class="auth-form" id="signin" role="tabpanel" aria-labelledby="signin-tab" novalidate>
          <div class="auth-field"><label for="signin-email">Email address</label><input class="auth-input" id="signin-email" name="email" type="email" autocomplete="email" placeholder="you@company.com" required></div>
          <div class="auth-field"><label for="signin-password">Password</label><div class="auth-input-wrap"><input class="auth-input has-toggle" id="signin-password" name="password" type="password" autocomplete="current-password" placeholder="Enter your password" required><button class="password-toggle" type="button" aria-controls="signin-password" aria-pressed="false">Show</button></div></div>
          <button class="auth-submit" type="submit">Sign in</button>
        </form>
        <form class="auth-form" id="signup" role="tabpanel" aria-labelledby="signup-tab" hidden novalidate>
          <div class="auth-field"><label for="signup-name">Your name</label><input class="auth-input" id="signup-name" name="name" autocomplete="name" placeholder="Alex Morgan" required></div>
          <div class="auth-field"><label for="signup-email">Email address</label><input class="auth-input" id="signup-email" name="email" type="email" autocomplete="email" placeholder="you@company.com" required></div>
          <div class="auth-field"><label for="signup-password">Password</label><div class="auth-input-wrap"><input class="auth-input has-toggle" id="signup-password" name="password" type="password" autocomplete="new-password" placeholder="At least 8 characters" minlength="8" required><button class="password-toggle" type="button" aria-controls="signup-password" aria-pressed="false">Show</button></div></div>
          <button class="auth-submit" type="submit">Create account</button>
        </form>
        <p class="auth-message" id="message" role="status" aria-live="polite"></p>
        <p class="auth-footnote">Your account is protected with secure sign-in.</p>
      </section>
    </main>
    <script>${oauthQueryScript}
const message=document.querySelector("#message");
function showMessage(text,state="error"){message.textContent=text;message.dataset.state=state;}
async function send(path,body){const q=oauthQuery();const response=await fetch("/api/auth/"+path+(q?"?"+q:""),{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw new Error(data.message||"Sign-in failed.");if(data.url){location.assign(data.url);return data}return data}
function values(form){return Object.fromEntries(new FormData(form).entries());}
function setBusy(form,busy){const button=form.querySelector(".auth-submit");button.disabled=busy;button.textContent=busy?(form.id==="signin"?"Signing in…":"Creating account…"):(form.id==="signin"?"Sign in":"Create account");form.setAttribute("aria-busy",String(busy));}
function bindForm(id,path,success,onSuccess){const form=document.querySelector("#"+id);form.addEventListener("submit",async event=>{event.preventDefault();if(!form.reportValidity())return;showMessage("");setBusy(form,true);try{const result=await send(path,values(form));if(onSuccess)await onSuccess(result);showMessage(success,"success");}catch(error){showMessage(error instanceof Error?error.message:"Something went wrong. Please try again.");}finally{setBusy(form,false);}});}
bindForm("signin","sign-in/email","Signed in. Continue the connection in your MCP client.");
bindForm("signup","sign-up/email","Account created. Continue the connection in your MCP client.",async result=>{if(result.token||document.cookie)await send("oauth2/continue",{created:true,oauth_query:oauthQuery()});});
const tabs=[...document.querySelectorAll(".auth-tab")];
for(const tab of tabs){tab.addEventListener("click",()=>{const signup=tab.id==="signup-tab";document.querySelector("#signin").hidden=signup;document.querySelector("#signup").hidden=!signup;tabs.forEach(item=>{const selected=item===tab;item.setAttribute("aria-selected",String(selected));item.tabIndex=selected?0:-1;});document.querySelector("#auth-title").textContent=signup?"Create your account":"Welcome to Stockroom";document.querySelector(".auth-heading p").textContent=signup?"Get started with your Stockroom workspace.":"Sign in to continue to your workspace.";showMessage("");});}
document.querySelector(".auth-tabs").addEventListener("keydown",event=>{const offset=event.key==="ArrowRight"?1:event.key==="ArrowLeft"?-1:0;if(!offset)return;event.preventDefault();const current=tabs.indexOf(document.activeElement);tabs[(current+offset+tabs.length)%tabs.length].click();tabs[(current+offset+tabs.length)%tabs.length].focus();});
for(const toggle of document.querySelectorAll(".password-toggle")){toggle.addEventListener("click",()=>{const input=document.getElementById(toggle.getAttribute("aria-controls"));const showing=input.type==="password";input.type=showing?"text":"password";toggle.textContent=showing?"Hide":"Show";toggle.setAttribute("aria-pressed",String(showing));});}
</script>`,
    "auth-page",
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
