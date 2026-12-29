"use client";
import { useEffect, useState } from "react";
const links = {x:"https://developer.x.com",linkedin:"https://developer.linkedin.com",igpost:"https://developers.facebook.com/docs/instagram-platform/",
  facebook: "https://developers.facebook.com/docs/pages-api/posts/",
  telegram: "https://t.me/BotFather",
  whatsapp: "https://developers.facebook.com/docs/whatsapp",
  messenger: "https://developers.facebook.com/docs/messenger-platform",
  instagram: "https://developers.facebook.com/docs/instagram-platform",
};
type State = {
  ready: boolean;
  url?: string;
  meta: boolean;
  links: {
    channel: keyof typeof links;
    account?: string;
    checked?: string;
    status?: string;
  }[];
};
export function Channels() {
  const [state, set] = useState<State>(),
    [msg, say] = useState(""),
    [busy, wait] = useState(false);
  async function load(body?: object) {
    wait(true);
    try {
      const r = await fetch("/api/channels", {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      if (body) {
        say("Updated. Check the latest validation below.");
        await load();
      } else set(data);
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <section className="panel beta-workspace">
      <h2>Messaging and publishing</h2>
      <p>
        Receive text, classify leads and prepare replies for human review. Only
        connect accounts you administer. Never share a token in chat.
      </p>
      {state && !state.ready && (
        <p>Requires a live workspace and server-side CONNECTOR_TOKEN_KEY.</p>
      )}
      <p role="status">{msg}</p>
      {state?.links.map(({ channel, account, checked, status }) => (
        <details key={channel} style={{ padding: "12px 0" }}>
          <summary>
            {channel.toUpperCase()} ·{" "}
            {account
              ? status === "check failed"
                ? "Check failed"
                : account + " · Verified " + new Date(checked!).toLocaleString()
              : "Unlinked"}
          </summary>
          <p>
            <a
              className="rm-link"
              href={links[channel]}
              target="_blank"
              rel="noreferrer"
            >
              Official setup ↗
            </a>{" "}
            {channel==="linkedin"?"Member OAuth token with openid, profile and w_member_social. Use the verified member ID when scheduling.":channel==="x"?"User OAuth token with users.read, tweet.read and tweet.write. Check API billing before scheduling.":channel==="igpost"?"Instagram professional account ID and Meta token with instagram_basic and instagram_content_publish. Supply a public JPEG URL when scheduling.":channel === "facebook"
              ? "Public publishing only. Use a Page ID and approved Page token with pages_manage_posts and pages_read_engagement. Read validation does not confirm publishing permission."
              : channel === "telegram"
                ? "Create a bot with /newbot. Paste its token, verify, then register the webhook. This replaces the bot’s previous webhook."
                : "Use an approved Meta app with messaging permissions. Enter the numeric phone number ID, Page ID or Instagram business ID and associated access token. Subscribe to messages in the Meta dashboard."}
          </p>
          {["whatsapp","messenger","instagram"].includes(channel) && !state.meta && (
            <p>
              Incoming messages require META_APP_SECRET and META_VERIFY_TOKEN.
            </p>
          )}
          <p>
            Callback · {state.url || "Set CHANNEL_PUBLIC_URL on the server"}
          </p>
          {state.ready && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  void load({
                    action: "connect",
                    channel,
                    ...Object.fromEntries(new FormData(form)),
                  });
                  form.reset();
                }}
              >
                {!["x","linkedin","telegram"].includes(channel) && (
                  <label>
                    Account ID
                    <input name="account" required pattern="[0-9]+" />
                  </label>
                )}
                <label>
                  Token
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    name="token"
                  />
                </label>
                <button className="primary" disabled={busy}>
                  Verify and {account ? "reconnect" : "connect"}
                </button>
              </form>
              {account && (
                <div className="beta-actions">
                  {[
                    "test",
                    "remove",
                    ...(channel === "telegram" ? ["subscribe"] : []),
                  ].map((action) => (
                    <button
                      className="secondary"
                      disabled={busy}
                      key={action}
                      onClick={() => {
                        if (
                          action === "test" ||
                          confirm(
                            action === "remove"
                              ? "Remove local credentials? Revoke the token at the provider too."
                              : "Replace the current webhook?",
                          )
                        )
                          void load({ action, channel });
                      }}
                    >
                      {action === "test"
                        ? "Test connection"
                        : action === "remove"
                          ? "Disconnect"
                          : "Register webhook"}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </details>
      ))}
    </section>
  );
}
