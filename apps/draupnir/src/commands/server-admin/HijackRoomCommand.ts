// Copyright 2022 - 2024 Gnuxie <Gnuxie@protonmail.com>
// Copyright 2021, 2022 Marco Cirillo
//
// SPDX-License-Identifier: Apache-2.0
//
// SPDX-FileAttributionText: <text>
// This modified file incorporates work from mjolnir
// https://github.com/matrix-org/mjolnir
// </text>

import {
  ActionError,
  ActionResult,
  isError,
} from "@the-draupnir-project/matrix-protection-suite";
import { resolveRoomReferenceSafe } from "@the-draupnir-project/matrix-protection-suite-for-matrix-bot-sdk";
import {
  MatrixRoomReferencePresentationSchema,
  MatrixUserIDPresentationType,
  describeCommand,
  tuple,
} from "@the-draupnir-project/interface-manager";
import { Draupnir } from "../../Draupnir";
import { DraupnirInterfaceAdaptor } from "../DraupnirCommandPrerequisites";

export const SynapseAdminHijackRoomCommand = describeCommand({
  summary:
    "Make the specified user the admin of a room via the synapse admin API",
  parameters: tuple(
    {
      name: "room",
      acceptor: MatrixRoomReferencePresentationSchema,
    },
    {
      name: "user",
      acceptor: MatrixUserIDPresentationType,
    }
  ),
  async executor(
    draupnir: Draupnir,
    _info,
    _keywords,
    _rest,
    room,
    user
  ): Promise<ActionResult<void>> {
    if (!draupnir.config.admin?.enableMakeRoomAdminCommand) {
      return ActionError.Result("The make room admin command is disabled.");
    }
    const synapseAdminClient = draupnir.synapseAdminClient;
    if (synapseAdminClient === undefined) {
      return ActionError.Result(
        "Draupnir has no Synapse admin client, so it cannot make a user a room admin."
      );
    }
    const resolvedRoom = await resolveRoomReferenceSafe(draupnir.client, room);
    if (isError(resolvedRoom)) {
      return resolvedRoom;
    }
    return await synapseAdminClient.makeUserRoomAdmin(
      resolvedRoom.ok.toRoomIDOrAlias(),
      user.toString()
    );
  },
});

DraupnirInterfaceAdaptor.describeRenderer(SynapseAdminHijackRoomCommand, {
  isAlwaysSupposedToUseDefaultRenderer: true,
});
