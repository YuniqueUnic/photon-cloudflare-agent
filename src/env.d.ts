interface Env {
  AI: Ai;
  WORKERS_AI_MODEL?: string;
  PhotonAgent: DurableObjectNamespace<import("./agent").PhotonAgent>;
  PHOTON_PROJECT_ID?: string;
  PHOTON_API_KEY?: string;
  PHOTON_WEBHOOK_SECRET?: string;
  PHOTON_API_URL?: string;
  PHOTON_ALLOWED_USERS?: string;
}
