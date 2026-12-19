// Copyright 2022 Gnuxie <Gnuxie@protonmail.com>
// Copyright 2020 The Matrix.org Foundation C.I.C.
//
// SPDX-License-Identifier: Apache-2.0
//
// SPDX-FileAttributionText: <text>
// This modified file incorporates work from mjolnir
// https://github.com/matrix-org/mjolnir
// </text>

import { Result, isError } from "@gnuxie/typescript-result";
import {
  MatrixRoomReferencePresentationSchema,
  StringPresentationType,
  describeCommand,
  tuple,
} from "@the-draupnir-project/interface-manager";
import { Draupnir } from "../../Draupnir";
import { ActionError } from "@the-draupnir-project/matrix-protection-suite";
import { DraupnirInterfaceAdaptor } from "../DraupnirCommandPrerequisites";

export const SynapseAdminShutdownRoomCommand = describeCommand({
  summary:
    "Prevents access to the the room on this server and sends a message to all users that they have violated the terms of service.",
  parameters: tuple({
    name: "room",
    acceptor: MatrixRoomReferencePresentationSchema,
  }),
  rest: {
    name: "reason",
    acceptor: StringPresentationType,
  },
  keywords: {
    keywordDescriptions: {
      notify: {
        isFlag: true,
        description:
          "Whether to send the content violation notification message. This is an invitation that will be sent to the room's joined members which explains the reason for the shutdown.",
      },
    },
  },
  async executor(
    draupnir: Draupnir,
    _info,
    keywords,
    reasonParts,
    targetRoom
  ): Promise<Result<void>> {
    const notify = keywords.getKeywordValue<boolean>("notify", false);
    const synapseAdminClient = draupnir.synapseAdminClient;
    if (synapseAdminClient === undefined) {
      return ActionError.Result(
        "Draupnir has no Synapse admin client, so it cannot shut down a room."
      );
    }
    const resolvedRoom = await draupnir.clientPlatform
      .toRoomResolver()
      .resolveRoom(targetRoom);
    if (isError(resolvedRoom)) {
      return resolvedRoom;
    }
    const reason = reasonParts.join(" ");
    return await synapseAdminClient.shutdownRoomV2(
      resolvedRoom.ok.toRoomIDOrAlias(),
      {
        ...(notify
          ? { message: reason, new_room_user_id: draupnir.clientUserID }
          : {}),
        block: true,
        purge: true,
      }
    );
  },
});

DraupnirInterfaceAdaptor.describeRenderer(SynapseAdminShutdownRoomCommand, {
  isAlwaysSupposedToUseDefaultRenderer: true,
});
