'use strict';

// Every personal harness is always tracked by both runtimes. Team-wide
// analytics need an explicit per-device choice to avoid uploading a whole
// organization's usage from every developer's machine.
//
// micode (MiMo Code) is deliberately included even though mimocode.db imports
// Claude Code sessions and tokscale does not dedup those imports: every wired
// harness is tracked, and with no selection surface left there is no other way
// to reach MiMo data. The duplicated `claude` rows are a known upstream
// limitation. The two Qoder sites are local adapters whose token totals are
// reconstructed from content — the wire record marks them with
// `clientEstimated` while their credits are exact provider billing. No surface
// prefixes the reconstructed value with a marker.
//
// Adding a client means touching several spots that must agree on the id; the
// checklist lives in AGENTS.md ("Adding a tracked client").
const TRACKED_CLIENTS = 'claude,claude-desktop,codex,gemini,hermes,opencode,openclaw,cursor,antigravity,cline,kimi,qwen,grok,copilot,pi,zed,kilocode,roocode,commandcode,micode,micode-desktop,zcode,kiro,codebuddy,workbuddy,proma,deepseek-harness,qoder,qodercn,reasonix,amp,droid,mux,kilo,crush,goose,codebuff,freebuff,trae,warp,gjc,jcode,junie,opencodereview,devin-cli,devin-desktop,senpi,augment,kimchi,prime-agent,cherrystudio,mcode,fx,lmstudio,unsloth,hindsight,muse,aside,vibe,bb,capy,raven,empryo';

const TEAM_USAGE_CLIENTS = Object.freeze(['devin-cloud', 'factory-cloud']);
const SUPPORTED_CLIENTS = [TRACKED_CLIENTS, ...TEAM_USAGE_CLIENTS].join(',');

function isTeamUsageClient(client) {
  return TEAM_USAGE_CLIENTS.includes(client);
}

function trackedClientsForDevice(env = process.env) {
  const enabled = new Set(normalizeClientsCsv(env.TOKEN_MONITOR_TEAM_USAGE_CLIENTS ?? env.JIRAN_TEAM_USAGE_CLIENTS).split(','));
  return [TRACKED_CLIENTS, ...TEAM_USAGE_CLIENTS.filter((id) => enabled.has(id))].join(',');
}

function normalizeClientsCsv(value) {
  return String(value ?? '').split(',').map((client) => client.trim().toLowerCase()).filter(Boolean).join(',');
}

module.exports = {
  TRACKED_CLIENTS,
  TEAM_USAGE_CLIENTS,
  SUPPORTED_CLIENTS,
  isTeamUsageClient,
  trackedClientsForDevice,
  normalizeClientsCsv
};
