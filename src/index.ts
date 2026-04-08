import { join } from "node:path";
import { createExampleRuntime } from "./runtime/create-runtime.js";

async function main(): Promise<void> {
  const { workspace, kernel } = await createExampleRuntime(process.cwd());
  const primaryAgent = workspace.agents[0];

  if (!primaryAgent) {
    throw new Error("Example workspace must define at least one agent");
  }

  const session = await kernel.createSession();
  const attached = await kernel.attachWorkspaceAgent(session.id, primaryAgent.id);
  await kernel.projectAgent(session.id, primaryAgent.id);
  const inspection = await kernel.inspectSession(session.id);

  console.log(
    JSON.stringify(
      {
        workspace: workspace.id,
        session: session.id,
        attachment: attached.attachmentId,
        operations: kernel.listOperations().map((operation) => operation.metadata.id),
        generated: join(workspace.stateRoot, "sessions", session.id, "generated"),
        activeAttachments: inspection.activeAttachments.map((item) => ({
          attachmentId: item.attachmentId,
          agentId: item.agentId,
          adapterId: item.adapterId,
        })),
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
