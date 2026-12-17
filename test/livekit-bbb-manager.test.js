'use strict';

const { MEETING_ID, USER_ID } = require('./helpers.js');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const LiveKitBbbManager = require('../lib/livekit/livekit-bbb-manager.js');
const C = require('../lib/bbb/messages/Constants.js');

const VOICE_CONF = '12345';
const PARTICIPANT_SID = 'PA_user1';

const createManager = ({ rooms = [], participant } = {}) => {
  const published = [];
  const manager = new LiveKitBbbManager(
    {},
    {
      getParticipant: async () => {
        if (!participant) throw new Error('participant does not exist');
        return participant;
      },
    },
    {
      publish: (message, channel) => published.push({ message: JSON.parse(message), channel }),
    },
    new Map(rooms.map((room) => [room.name, room])),
  );

  return { manager, published };
};

const cachedRoom = (bbbParsedMetadata) => ({ name: MEETING_ID, bbbParsedMetadata });

// As livekit-server sends it for a participant who left: no metadata.
const micUnpublished = () => ({
  room: { name: MEETING_ID, metadata: '' },
  participant: { identity: USER_ID, sid: PARTICIPANT_SID, metadata: '' },
  track: { sid: 'TR_mic', source: 'microphone' },
});

const assertMuted = (published, voiceConf) => {
  assert.equal(published.length, 1);
  const [{ message, channel }] = published;
  assert.equal(channel, C.FROM_VOICE_CONF);
  assert.equal(message.core.header.name, C.USER_MUTED_IN_VOICE_CONF_EVT_MSG);
  assert.equal(message.core.header.voiceConf, voiceConf);
  assert.equal(message.envelope.routing.voiceConf, voiceConf);
  assert.deepEqual(message.core.body, {
    voiceConf,
    voiceUserId: PARTICIPANT_SID,
    muted: true,
  });
};

describe('LiveKitBbbManager: microphone unpublished', () => {
  it('uses the voiceConf of the participant', async () => {
    const { manager, published } = createManager({
      rooms: [cachedRoom({ bbb_voiceConf: 'room' })],
      participant: { metadata: JSON.stringify({ voiceConf: VOICE_CONF }) },
    });

    await manager.handleTrackUnpublished(micUnpublished());

    assertMuted(published, VOICE_CONF);
  });

  it('uses the voiceConf of the room when the participant is gone', async () => {
    const { manager, published } = createManager({
      rooms: [cachedRoom({ bbb_voiceConf: VOICE_CONF })],
    });

    await manager.handleTrackUnpublished(micUnpublished());

    assertMuted(published, VOICE_CONF);
  });

  it('sends nothing when the room is gone too', async () => {
    const { manager, published } = createManager();

    await manager.handleTrackUnpublished(micUnpublished());

    assert.deepEqual(published, []);
  });

  it('sends nothing for a room that is not the primary one', async () => {
    const { manager, published } = createManager({
      rooms: [cachedRoom({ bbb_voiceConf: VOICE_CONF })],
      participant: {
        metadata: JSON.stringify({ voiceConf: VOICE_CONF, bbb_roomPurpose: 'private' }),
      },
    });

    await manager.handleTrackUnpublished(micUnpublished());

    assert.deepEqual(published, []);
  });
});
