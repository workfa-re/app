export async function register() {
    if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production" &&
        process.env.NEXT_PHASE !== "phase-production-build" && process.env.WORKFARE_DEMO_ENABLED !== "true") {
        const { startVoIPWorker } = await import("./lib/calls/voip-worker");
        const { startAlertWorker } = await import("./lib/notifications/alert-worker");
        startVoIPWorker();
        startAlertWorker();
        const { startMeetingSweep } = await import("./lib/calls/meeting-server");
        startMeetingSweep();
        const { startExpertWorker } = await import("./lib/expert-worker");
        startExpertWorker();
    }
}
