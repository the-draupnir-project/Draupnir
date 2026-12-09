// Copyright 2022 Gnuxie <Gnuxie@protonmail.com>
// Copyright 2020 The Matrix.org Foundation C.I.C.
//
// SPDX-License-Identifier: Apache-2.0
//
// SPDX-FileAttributionText: <text>
// This modified file incorporates work from mjolnir
// https://github.com/matrix-org/mjolnir
// </text>

import { MatrixGlob } from "@vector-im/matrix-bot-sdk";
import {
  ActionError,
  Ok,
  RoomKicker,
  RoomResolver,
  SetRoomMembership,
  isError,
  Membership,
} from "@the-draupnir-project/matrix-protection-suite";
import {
  StringUserID,
  StringRoomID,
  MatrixRoomReference,
} from "@the-draupnir-project/matrix-basic-types";
import {
  DeadDocumentJSX,
  DocumentNode,
  MatrixRoomReferencePresentationSchema,
  MatrixUserIDPresentationType,
  StringPresentationType,
  describeCommand,
  tuple,
} from "@the-draupnir-project/interface-manager";
import { Result } from "@gnuxie/typescript-result";
import {
  DraupnirContextToCommandContextTranslator,
  DraupnirInterfaceAdaptor,
} from "./DraupnirCommandPrerequisites";
import { ThrottlingQueue } from "../queues/ThrottlingQueue";

type UsersToKick = Map<StringUserID, StringRoomID[]>;

function addUserToKick(
  map: UsersToKick,
  roomID: StringRoomID,
  userID: StringUserID
): UsersToKick {
  const userEntry =
    map.get(userID) ?? ((entry) => (map.set(userID, entry), entry))([]);
  userEntry.push(roomID);
  return map;
}

function renderUsersToKick(usersToKick: UsersToKick): DocumentNode {
  return (
    <fragment>
      <details>
        <summary>
          Kicking {usersToKick.size} unique users from protected rooms.
        </summary>
        {[...usersToKick.entries()].map(([userID, rooms]) => (
          <details>
            <summary>
              Kicking {userID} from {rooms.length} rooms.
            </summary>
            <ul>
              {rooms.map((room) => (
                <li>{room}</li>
              ))}
            </ul>
          </details>
        ))}
      </details>
    </fragment>
  );
}

export type DraupnirKickCommandContext = {
  roomKicker: RoomKicker;
  roomResolver: RoomResolver;
  setMembership: SetRoomMembership;
  taskQueue: ThrottlingQueue;
  noop: boolean;
};

export const DraupnirKickCommand = describeCommand({
  summary:
    "Kicks a user or all of those matching a glob in a particular room or all protected rooms. `--glob` must be provided to use globs. Can be scoped to a specific room with `--room`. Shows a preview of the users to kick and asks for confirmation unless `--no-confirm` is given.",
  parameters: tuple({
    name: "user",
    acceptor: MatrixUserIDPresentationType,
  }),
  keywords: {
    keywordDescriptions: {
      "no-confirm": {
        isFlag: true,
        description:
          "Runs the command without the preview of the kick and the confirmation prompt.",
      },
      glob: {
        isFlag: true,
        description:
          "Allows globs to be used to kick several users from rooms.",
      },
      room: {
        acceptor: MatrixRoomReferencePresentationSchema,
        description:
          "Allows the command to be scoped to just one protected room.",
      },
    },
  },
  rest: {
    name: "reason",
    acceptor: StringPresentationType,
  },
  async executor(
    {
      roomKicker,
      roomResolver,
      setMembership,
      taskQueue,
      noop,
    }: DraupnirKickCommandContext,
    _info,
    keywords,
    reasonParts,
    user
  ): Promise<Result<UsersToKick>> {
    const restrictToRoomReference =
      keywords.getKeywordValue<MatrixRoomReference>("room", undefined);
    const isNoConfirm = keywords.getKeywordValue<boolean>("no-confirm", false);
    const allowGlob = keywords.getKeywordValue<boolean>("glob", false);
    const isGlob =
      user.toString().includes("*") || user.toString().includes("?");
    if (isGlob && !allowGlob) {
      return ActionError.Result(
        "Wildcard bans require an additional argument `--glob` to confirm"
      );
    }
    const restrictToRoom = restrictToRoomReference
      ? await roomResolver.resolveRoom(restrictToRoomReference)
      : undefined;
    if (restrictToRoom !== undefined && isError(restrictToRoom)) {
      return restrictToRoom;
    }
    const restrictToRoomRevision =
      restrictToRoom === undefined
        ? undefined
        : setMembership.getRevision(restrictToRoom.ok.toRoomIDOrAlias());
    const roomsToKickWithin =
      restrictToRoomRevision !== undefined
        ? [restrictToRoomRevision]
        : setMembership.allRooms;
    const reason = reasonParts.join(" ");
    const kickRule = new MatrixGlob(user.toString());
    const usersToKick: UsersToKick = new Map();
    for (const revision of roomsToKickWithin) {
      for (const member of revision.members()) {
        switch (member.membership) {
          case Membership.Join:
          case Membership.Invite:
          case Membership.Knock: {
            if (kickRule.test(member.userID)) {
              addUserToKick(
                usersToKick,
                revision.room.toRoomIDOrAlias(),
                member.userID
              );
              if (isNoConfirm && !noop) {
                taskQueue.push(() => {
                  return roomKicker.kickUser(
                    revision.room.toRoomIDOrAlias(),
                    member.userID,
                    reason
                  );
                });
              }
            }
          }
        }
      }
    }
    return Ok(usersToKick);
  },
});

DraupnirContextToCommandContextTranslator.registerTranslation(
  DraupnirKickCommand,
  function (draupnir) {
    return {
      roomKicker: draupnir.clientPlatform.toRoomKicker(),
      roomResolver: draupnir.clientPlatform.toRoomResolver(),
      setMembership: draupnir.protectedRoomsSet.setRoomMembership,
      taskQueue: draupnir.taskQueue,
      noop: draupnir.config.noop,
    };
  }
);

export function renderKickConfirmationPrompt(
  result: Result<UsersToKick>
): Result<DocumentNode | undefined> {
  if (isError(result)) {
    return Ok(undefined);
  }
  if (result.ok.size === 0) {
    // There is nobody to kick, so there is nothing to confirm. The
    // adaptor treats Ok(undefined) as "do not render a prompt", and the
    // default renderer still reports the empty result.
    return Ok(undefined);
  }
  return Ok(<root>{renderUsersToKick(result.ok)}</root>);
}

DraupnirInterfaceAdaptor.describeRenderer(DraupnirKickCommand, {
  confirmationPromptJSXRenderer: renderKickConfirmationPrompt,
  JSXRenderer(result) {
    if (isError(result)) {
      return Ok(undefined);
    }
    return Ok(<root>{renderUsersToKick(result.ok)}</root>);
  },
});
