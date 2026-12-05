// Copyright 2022 - 2025 Gnuxie <Gnuxie@protonmail.com>
// Copyright 2019 - 2021 The Matrix.org Foundation C.I.C.
//
// SPDX-License-Identifier: Apache-2.0
//
// SPDX-FileAttributionText: <text>
// This modified file incorporates work from mjolnir
// https://github.com/matrix-org/mjolnir
// </text>

import {
  ActionResult,
  PolicyRoomEditor,
  PolicyRuleType,
  isError,
  Ok,
  PolicyRoomManager,
  RoomResolver,
  RoomStateManager,
  WatchedPolicyRooms,
} from "@the-draupnir-project/matrix-protection-suite";
import {
  MatrixRoomID,
  MatrixRoomReference,
  MatrixUserID,
  StringUserID,
  Permalinks,
  userServerName,
} from "@the-draupnir-project/matrix-basic-types";
import {
  BasicInvocationInformation,
  DeadDocumentJSX,
  MatrixRoomIDPresentationType,
  MatrixRoomReferencePresentationSchema,
  MatrixUserIDPresentationType,
  StringPresentationType,
  DocumentNode,
  TextPresentationRenderer,
  describeCommand,
  tuple,
  union,
} from "@the-draupnir-project/interface-manager";
import {
  DraupnirContextToCommandContextTranslator,
  DraupnirInterfaceAdaptor,
} from "./DraupnirCommandPrerequisites";
import { ResultError } from "@gnuxie/typescript-result";

export async function findPolicyRoomEditorFromRoomReference(
  roomResolver: RoomResolver,
  policyRoomManager: PolicyRoomManager,
  policyRoomReference: MatrixRoomReference
): Promise<ActionResult<PolicyRoomEditor>> {
  const policyRoomID = await roomResolver.resolveRoom(policyRoomReference);
  if (isError(policyRoomID)) {
    return policyRoomID;
  }
  return await policyRoomManager.getPolicyRoomEditor(policyRoomID.ok);
}

export type DraupnirBanCommandContext = {
  policyRoomManager: PolicyRoomManager;
  roomStateManager: RoomStateManager;
  watchedPolicyRooms: WatchedPolicyRooms;
  defaultReasons: string[];
  roomResolver: RoomResolver;
  clientUserID: StringUserID;
};

export const DraupnirBanCommand = describeCommand({
  summary: "Bans an entity from the policy list.",
  parameters: tuple(
    {
      name: "entity",
      description:
        "The entity to ban. This can be a user ID, or server name. For rooms please see the takedown command",
      acceptor: union(
        MatrixUserIDPresentationType,
        MatrixRoomReferencePresentationSchema,
        StringPresentationType
      ),
    },
    {
      name: "list",
      acceptor: union(
        MatrixRoomReferencePresentationSchema,
        StringPresentationType
      ),
      prompt: async function ({
        policyRoomManager,
        roomStateManager,
        watchedPolicyRooms,
        clientUserID,
      }: DraupnirBanCommandContext) {
        const rooms = policyRoomManager.getEditablePolicyRoomIDs(
          clientUserID,
          PolicyRuleType.User
        );
        const roomNamesResult = await roomStateManager.getRoomNames(rooms);
        if (isError(roomNamesResult)) {
          return roomNamesResult;
        }
        return Ok({
          suggestions: rooms.map((room) =>
            MatrixRoomIDPresentationType.wrap(room)
          ),
          renderSuggestion(suggestion): DocumentNode {
            const room = suggestion.object;
            if (!(room instanceof MatrixRoomID)) {
              return (
                <fragment>
                  {TextPresentationRenderer.render(suggestion)}
                </fragment>
              );
            }
            const roomID = room.toRoomIDOrAlias();
            const shortcode = watchedPolicyRooms.allRooms.find(
              (watchedRoom) => watchedRoom.room.toRoomIDOrAlias() === roomID
            )?.revision.shortcode;
            return (
              <a
                href={Permalinks.forRoom(roomID, [
                  userServerName(clientUserID),
                ])}
              >
                {roomNamesResult.ok.get(roomID) ?? roomID}
                {shortcode === undefined ? "" : ` (${shortcode})`}
              </a>
            );
          },
        });
      },
    }
  ),
  rest: {
    name: "reason",
    description: "The reason for the ban.",
    acceptor: StringPresentationType,
    prompt: async function ({ defaultReasons }: DraupnirBanCommandContext) {
      return Ok({
        suggestions: defaultReasons.map((reason) =>
          StringPresentationType.wrap(reason)
        ),
      });
    },
  },
  async executor(
    {
      watchedPolicyRooms,
      policyRoomManager,
      roomResolver,
    }: DraupnirBanCommandContext,
    _info: BasicInvocationInformation,
    _keywords,
    reasonParts,
    entity,
    policyRoomDesignator
  ): Promise<ActionResult<string>> {
    const policyRoomReference =
      typeof policyRoomDesignator === "string"
        ? Ok(
            watchedPolicyRooms.findPolicyRoomFromShortcode(policyRoomDesignator)
              ?.room
          )
        : Ok(policyRoomDesignator);
    if (isError(policyRoomReference)) {
      return policyRoomReference;
    }
    if (policyRoomReference.ok === undefined) {
      return ResultError.Result(
        `Unable to find a policy room from the shortcode ${policyRoomDesignator.toString()}`
      );
    }
    const policyListEditorResult = await findPolicyRoomEditorFromRoomReference(
      roomResolver,
      policyRoomManager,
      policyRoomReference.ok
    );
    if (isError(policyListEditorResult)) {
      return policyListEditorResult;
    }
    const policyListEditor = policyListEditorResult.ok;
    const reason = reasonParts.join(" ");
    if (entity instanceof MatrixUserID) {
      return await policyListEditor.banEntity(
        PolicyRuleType.User,
        entity.toString(),
        reason
      );
    } else if (typeof entity === "string") {
      return await policyListEditor.banEntity(
        PolicyRuleType.Server,
        entity,
        reason
      );
    } else {
      const resolvedRoomReference = await roomResolver.resolveRoom(entity);
      if (isError(resolvedRoomReference)) {
        return resolvedRoomReference;
      }
      return await policyListEditor.banEntity(
        PolicyRuleType.Room,
        resolvedRoomReference.ok.toRoomIDOrAlias(),
        reason
      );
    }
  },
});

DraupnirContextToCommandContextTranslator.registerTranslation(
  DraupnirBanCommand,
  function (draupnir) {
    return {
      policyRoomManager: draupnir.policyRoomManager,
      roomStateManager: draupnir.roomStateManager,
      watchedPolicyRooms: draupnir.protectedRoomsSet.watchedPolicyRooms,
      defaultReasons: draupnir.config.commands.ban.defaultReasons,
      roomResolver: draupnir.clientPlatform.toRoomResolver(),
      clientUserID: draupnir.clientUserID,
    };
  }
);

DraupnirInterfaceAdaptor.describeRenderer(DraupnirBanCommand, {
  isAlwaysSupposedToUseDefaultRenderer: true,
});
