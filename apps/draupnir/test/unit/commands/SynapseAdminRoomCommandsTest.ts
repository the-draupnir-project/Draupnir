// SPDX-FileCopyrightText: 2024 Gnuxie <Gnuxie@protonmail.com>
//
// SPDX-License-Identifier: Apache-2.0

import { CommandExecutorHelper } from "@the-draupnir-project/interface-manager";
import {
  MatrixRoomReference,
  MatrixUserID,
  StringRoomID,
  StringUserID,
} from "@the-draupnir-project/matrix-basic-types";
import {
  ActionError,
  ActionResult,
  Ok,
  isError,
} from "@the-draupnir-project/matrix-protection-suite";
import expect from "expect";
import { SynapseAdminHijackRoomCommand } from "../../../src/commands/server-admin/HijackRoomCommand";
import { SynapseAdminShutdownRoomCommand } from "../../../src/commands/server-admin/ShutdownRoomCommand";
import { Draupnir } from "../../../src/Draupnir";

const RoomID = "!room:example.com" as StringRoomID;
const TargetUserID = "@target:example.com" as StringUserID;

type FakeAdminCalls = {
  makeUserRoomAdmin: [string, string][];
  shutdownRoomV2: [string, unknown][];
};

function createFakeAdminClient(
  calls: FakeAdminCalls,
  makeAdminResult: ActionResult<void> = Ok(undefined)
) {
  return {
    // MAS blocks the Synapse admin whoami-style probe, so it errors.
    async isSynapseAdmin() {
      return ActionError.Result("M_UNRECOGNIZED");
    },
    async makeUserRoomAdmin(roomID: string, userID: string) {
      calls.makeUserRoomAdmin.push([roomID, userID]);
      return makeAdminResult;
    },
    async shutdownRoomV2(roomID: string, options: unknown) {
      calls.shutdownRoomV2.push([roomID, options]);
      return Ok(undefined);
    },
  };
}

function createFakeDraupnir(
  adminClient: unknown,
  enableMakeRoomAdminCommand = true
) {
  const room = MatrixRoomReference.fromRoomID(RoomID);
  return {
    config: { admin: { enableMakeRoomAdminCommand } },
    synapseAdminClient: adminClient,
    clientUserID: "@draupnir:example.com" as StringUserID,
    client: {},
    clientPlatform: {
      toRoomResolver() {
        return {
          async resolveRoom() {
            return Ok(room);
          },
        };
      },
    },
  };
}

describe("Synapse admin room commands under MAS", function () {
  it("hijack makes the user room admin even when the admin probe errors", async function () {
    const calls: FakeAdminCalls = { makeUserRoomAdmin: [], shutdownRoomV2: [] };
    const draupnir = createFakeDraupnir(createFakeAdminClient(calls));
    const result = await CommandExecutorHelper.execute(
      SynapseAdminHijackRoomCommand,
      draupnir as unknown as Draupnir,
      {},
      MatrixRoomReference.fromRoomID(RoomID),
      MatrixUserID.fromUserID(TargetUserID)
    );
    expect(result.isOkay).toBe(true);
    expect(calls.makeUserRoomAdmin).toEqual([[RoomID, TargetUserID]]);
  });

  it("hijack returns the error when making the user admin fails", async function () {
    const calls: FakeAdminCalls = { makeUserRoomAdmin: [], shutdownRoomV2: [] };
    const draupnir = createFakeDraupnir(
      createFakeAdminClient(calls, ActionError.Result("M_FORBIDDEN"))
    );
    const result = await CommandExecutorHelper.execute(
      SynapseAdminHijackRoomCommand,
      draupnir as unknown as Draupnir,
      {},
      MatrixRoomReference.fromRoomID(RoomID),
      MatrixUserID.fromUserID(TargetUserID)
    );
    expect(isError(result)).toBe(true);
  });

  it("hijack is refused when the command is disabled in config", async function () {
    const calls: FakeAdminCalls = { makeUserRoomAdmin: [], shutdownRoomV2: [] };
    const draupnir = createFakeDraupnir(createFakeAdminClient(calls), false);
    const result = await CommandExecutorHelper.execute(
      SynapseAdminHijackRoomCommand,
      draupnir as unknown as Draupnir,
      {},
      MatrixRoomReference.fromRoomID(RoomID),
      MatrixUserID.fromUserID(TargetUserID)
    );
    expect(isError(result)).toBe(true);
    expect(calls.makeUserRoomAdmin).toEqual([]);
  });

  it("hijack and shutdown report an error when there is no admin client", async function () {
    const draupnir = createFakeDraupnir(undefined) as unknown as Draupnir;
    const hijack = await CommandExecutorHelper.execute(
      SynapseAdminHijackRoomCommand,
      draupnir,
      {},
      MatrixRoomReference.fromRoomID(RoomID),
      MatrixUserID.fromUserID(TargetUserID)
    );
    expect(isError(hijack)).toBe(true);
    const shutdown = await CommandExecutorHelper.execute(
      SynapseAdminShutdownRoomCommand,
      draupnir,
      { rest: ["spam"] },
      MatrixRoomReference.fromRoomID(RoomID)
    );
    expect(isError(shutdown)).toBe(true);
  });

  it("shutdown runs the real shutdown when the admin probe errors", async function () {
    const calls: FakeAdminCalls = { makeUserRoomAdmin: [], shutdownRoomV2: [] };
    const draupnir = createFakeDraupnir(createFakeAdminClient(calls));
    const result = await CommandExecutorHelper.execute(
      SynapseAdminShutdownRoomCommand,
      draupnir as unknown as Draupnir,
      { rest: ["spam"] },
      MatrixRoomReference.fromRoomID(RoomID)
    );
    expect(result.isOkay).toBe(true);
    expect(calls.shutdownRoomV2).toEqual([
      [RoomID, { block: true, purge: true }],
    ]);
  });
});
