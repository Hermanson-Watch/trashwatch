async function connect() {
  if (location.protocol === "https:") {
    const session = await fetch("/_auth/session", {cache:"no-store",redirect:"error"});
    if (!session.ok) { location.replace("/_auth/login"); throw new Error("Sitzung abgelaufen"); }
    const {user} = await session.json();
    if (!user?.id) throw new Error("Ungültige Testsitzung.");
    // The existing report UI retains its client interface, but the Worker
    // supplies the real credentials from the HttpOnly cookie.
    const marker = "cookie-session";
    p0Config = {url:location.origin, publicKey:marker};
    const {createClient} = await import("./p0-sdk.mjs");
    const sdk = createClient(location.origin, marker, {accessToken: async () => marker});
    const client = {
      auth: {getSession: async () => ({data:{session:{user,access_token:marker}}})},
      from: sdk.from.bind(sdk),
      functions: sdk.functions,
    };
    $("betaLogout").onclick = async () => {
      const r=await fetch("/_auth/logout",{method:"POST",redirect:"manual"});
      if(r.ok) location.replace("/_auth/login");
      else $("betaLogoutStatus").textContent="Abmeldung fehlgeschlagen.";
    };
    $("betaGate").hidden=true; $("betaShell").hidden=false; $("homeTitle").focus();
    return client;
  }
  const response = await fetch("./beta-config.json", { cache: "no-store", redirect: "error" });
  if (!response.ok) throw new Error("Beta-Konfiguration fehlt.");
  p0Config = betaConfig(await response.json(), location.href);
  const { createClient } = await import("./p0-sdk.mjs");
  const betaClient = createClient(p0Config.url, p0Config.publicKey);
  const unauthorized = "Zugang zur Testversion nicht freigeschaltet.";
  const gate = $("betaGate");
  const shell = $("betaShell");
  async function allowed() {
    const { data, error } = await betaClient.auth.getUser();
    if (error || !data.user || data.user.is_anonymous) return false;
    const grant = await betaClient.rpc("beta_can_access");
    return grant.data === true && !grant.error;
  }
  $("betaLogout").onclick = async () => {
    const revoked = await betaClient.rpc("beta_revoke_current_session");
    if (revoked.error || revoked.data !== true) {
      $("betaLogoutStatus").textContent = "Abmeldung fehlgeschlagen. Bitte erneut versuchen.";
      return;
    }
    const result = await betaClient.auth.signOut({ scope: "local" });
    if (result.error) {
      $("betaLogoutStatus").textContent = "Abmeldung fehlgeschlagen. Bitte erneut versuchen.";
      return;
    }
    location.reload();
  };
  if (!(await allowed())) {
    await new Promise(resolve => {
      $("betaSubmit").disabled = false;
      $("betaLogin").onsubmit = async event => {
        event.preventDefault();
        const submit = $("betaSubmit");
        if (submit.disabled) return;
        submit.disabled = true;
        try {
          const result = await betaClient.auth.signInWithPassword({
            email: $("betaEmail").value.trim(), password: $("betaPassword").value,
          });
          $("betaPassword").value = "";
          if (result.error || !(await allowed())) {
            await betaClient.auth.signOut({ scope: "local" });
            $("betaStatus").textContent = unauthorized;
            return;
          }
          resolve();
        } catch {
          $("betaStatus").textContent = unauthorized;
        } finally {
          submit.disabled = false;
        }
      };
    });
  }
  gate.hidden = true;
  shell.hidden = false;
  $("homeTitle").focus();
  return betaClient;
}
