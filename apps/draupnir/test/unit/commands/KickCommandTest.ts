// SPDX-FileCopyrightText: 2024 Gnuxie <Gnuxie@protonmail.com>
//
// SPDX-License-Identifier: Apache-2.0

import { CommandExecutorHelper } from "@the-draupnir-project/interface-manager";
import type {
  DocumentNode,
  LeafNode,
} from "@the-draupnir-project/interface-manager";
import {
  MatrixRoomID,
  MatrixUserID,
  StringRoomID,
  StringUserID,
  userServerName,
} from "@the-draupnir-project/matrix-basic-types";
import {
  ActionError,
  Logger,
  Membership,
  Ok,
  RoomKicker,
  RoomResolver,
  describeProtectedRoomsSet,
  isError,
  isOk,
} from "@the-draupnir-project/matrix-protection-suite";
import {
  DraupnirKickCommand,
  renderKickConfirmationPrompt,
} from "../../../src/commands/KickCommand";
import { ThrottlingQueue } from "../../../src/queues/ThrottlingQueue";
import ManagementRoomOutput from "../../../src/managementroom/ManagementRoomOutput";
import { createMock } from "ts-auto-mock";
import expect from "expect";

const log = new Logger("KickCommandTest");

async function createProtectedRooms() {
  return await describeProtectedRoomsSet({
    rooms: [
      {
        membershipDescriptions: [...Array<unknown>(50)].map((_, index) => ({
          membership: Membership.Join,
          sender: `@${index}:testserver.example.com` as StringUserID,
        })),
      },
      {
        membershipDescriptions: [
          {
            membership: Membership.Join,
            sender: `@alice:testserver.example.com` as StringUserID,
          },
          {
            membership: Membership.Join,
            sender: `@bob:bob.example.com` as StringUserID,
          },
        ],
      },
    ],
  });
}

const managmenetRoomOutput = createMock<ManagementRoomOutput>({
  logMessage(_level, module, message, _additionalRoomIds, _isRecursive) {
    log.error(module, message);
    throw new TypeError(`We don't expect to be logging anything`);
  },
});
const taskQueue = new ThrottlingQueue(managmenetRoomOutput, 0);

describe("Test the KickCommand", function () {
  const roomResolver = createMock<RoomResolver>({
    async resolveRoom(roomReference) {
      if (roomReference instanceof MatrixRoomID) {
        return Ok(roomReference);
      }
      throw new TypeError(`We don't really expect to resolve anything`);
    },
  });
  it("Will kick users from protected rooms when a glob is used", async function () {
    const { protectedRoomsSet } = await createProtectedRooms();
    const kickQueue = new ThrottlingQueue(managmenetRoomOutput, 0);
    const roomKicker = createMock<RoomKicker>({
      async kickUser(_room, userID, _reason) {
        // We should only kick users that match the glob...
        expect(userServerName(userID)).toBe("testserver.example.com");
        return Ok(undefined);
      },
    });
    const kickResult = await CommandExecutorHelper.execute(
      DraupnirKickCommand,
      {
        taskQueue: kickQueue,
        setMembership: protectedRoomsSet.setRoomMembership,
        roomKicker,
        roomResolver,
        noop: false,
      },
      {
        keywords: { glob: true, "no-confirm": true },
      },
      MatrixUserID.fromUserID(`@*:testserver.example.com` as StringUserID)
    );
    if (isError(kickResult)) {
      throw new TypeError(`We don't expect the kick command itself to fail`);
    }
    const usersToKick = kickResult.ok;
    expect(usersToKick.size).toBe(51);
    expect(kickQueue.length).toBe(51);
  });
  it("Will not kick anyone without --no-confirm, it only returns the users that would be kicked", async function () {
    const { protectedRoomsSet } = await createProtectedRooms();
    const previewQueue = new ThrottlingQueue(managmenetRoomOutput, 0);
    const kickResult = await CommandExecutorHelper.execute(
      DraupnirKickCommand,
      {
        taskQueue: previewQueue,
        setMembership: protectedRoomsSet.setRoomMembership,
        roomKicker: createMock<RoomKicker>(),
        roomResolver,
        noop: false,
      },
      {
        keywords: { glob: true },
      },
      MatrixUserID.fromUserID(`@*:testserver.example.com` as StringUserID)
    );
    if (isError(kickResult)) {
      throw new TypeError(`We don't expect the kick command itself to fail`);
    }
    const usersToKick = kickResult.ok;
    expect(usersToKick.size).toBe(51);
    expect(previewQueue.length).toBe(0);
  });
  it("Will not kick anyone when noop is set, even with --no-confirm", async function () {
    const { protectedRoomsSet } = await createProtectedRooms();
    const noopQueue = new ThrottlingQueue(managmenetRoomOutput, 0);
    const kickResult = await CommandExecutorHelper.execute(
      DraupnirKickCommand,
      {
        taskQueue: noopQueue,
        setMembership: protectedRoomsSet.setRoomMembership,
        roomKicker: createMock<RoomKicker>(),
        roomResolver,
        noop: true,
      },
      {
        keywords: { glob: true, "no-confirm": true },
      },
      MatrixUserID.fromUserID(`@*:testserver.example.com` as StringUserID)
    );
    if (isError(kickResult)) {
      throw new TypeError(`We don't expect the kick command itself to fail`);
    }
    const usersToKick = kickResult.ok;
    expect(usersToKick.size).toBe(51);
    expect(noopQueue.length).toBe(0);
  });
  it("Will refuse to kick anyone with a glob if the glob flag is not set", async function () {
    const { protectedRoomsSet } = await createProtectedRooms();
    const kickResult = await CommandExecutorHelper.execute(
      DraupnirKickCommand,
      {
        taskQueue,
        setMembership: protectedRoomsSet.setRoomMembership,
        roomKicker: createMock<RoomKicker>(),
        roomResolver,
        noop: false,
      },
      {},
      MatrixUserID.fromUserID(`@*:testserver.example.com` as StringUserID)
    );
    expect(isError(kickResult)).toBe(true);
  });
  it("Will limit the scope to one room if the --room option is provided", async function () {
    const { protectedRoomsSet } = await createProtectedRooms();
    const targetRoom = protectedRoomsSet.allProtectedRooms[1];
    if (targetRoom === undefined) {
      throw new TypeError(`Something is wrong with the test!!`);
    }
    const roomKicker = createMock<RoomKicker>({
      async kickUser(room, userID, _reason) {
        // We should only kick users that match the glob...
        expect(userServerName(userID)).toBe("testserver.example.com");
        // We should only kick users in the target room.
        expect(room.toString()).toBe(targetRoom.toRoomIDOrAlias());
        return Ok(undefined);
      },
    });
    const kickResult = await CommandExecutorHelper.execute(
      DraupnirKickCommand,
      {
        taskQueue,
        setMembership: protectedRoomsSet.setRoomMembership,
        roomKicker,
        roomResolver,
        noop: false,
      },
      {
        keywords: { glob: true, room: targetRoom, "no-confirm": true },
      },
      MatrixUserID.fromUserID(`@*:testserver.example.com` as StringUserID)
    );
    if (isError(kickResult)) {
      throw new TypeError(`We don't expect the kick command itself to fail`);
    }
    const usersToKick = kickResult.ok;
    expect(usersToKick.size).toBe(1);
  });
});

function collectDocumentText(node: DocumentNode | LeafNode): string {
  if (node.leafNode) {
    return node.data;
  }
  return node.getChildren().map(collectDocumentText).join("");
}

describe("Test the KickCommand confirmation prompt renderer", function () {
  it("Renders the users to kick in the confirmation prompt", function () {
    const usersToKick = new Map<StringUserID, StringRoomID[]>([
      [
        "@alice:testserver.example.com" as StringUserID,
        ["!room1:testserver.example.com" as StringRoomID],
      ],
      [
        "@bob:testserver.example.com" as StringUserID,
        [
          "!room1:testserver.example.com" as StringRoomID,
          "!room2:testserver.example.com" as StringRoomID,
        ],
      ],
    ]);
    const rendered = renderKickConfirmationPrompt(Ok(usersToKick));
    if (isError(rendered)) {
      throw new TypeError(`We don't expect the renderer itself to fail`);
    }
    expect(rendered.ok).not.toBe(undefined);
    if (rendered.ok === undefined) {
      throw new TypeError(`We expect a document for a non-empty kick list`);
    }
    const text = collectDocumentText(rendered.ok);
    expect(text).toContain("Kicking 2 unique users from protected rooms.");
    expect(text).toContain("@alice:testserver.example.com");
    expect(text).toContain("@bob:testserver.example.com");
  });
  it("Renders nothing for the confirmation prompt when the command failed", function () {
    const rendered = renderKickConfirmationPrompt(
      ActionError.Result("Something went wrong")
    );
    expect(isOk(rendered)).toBe(true);
    if (isError(rendered)) {
      throw new TypeError(`We don't expect the renderer itself to fail`);
    }
    expect(rendered.ok).toBe(undefined);
  });
  it("Renders nothing for the confirmation prompt when there is nobody to kick", function () {
    const rendered = renderKickConfirmationPrompt(
      Ok(new Map<StringUserID, StringRoomID[]>())
    );
    expect(isOk(rendered)).toBe(true);
    if (isError(rendered)) {
      throw new TypeError(`We don't expect the renderer itself to fail`);
    }
    expect(rendered.ok).toBe(undefined);
  });
});
