console.error("Do not pass an organization ID to a shell script. Start the local Worker, sign in through Better Auth, then open /seed-company; it derives and verifies the active company from your signed-in session.");
process.exitCode = 1;
