import { useState, type FormEvent } from 'react';
import { onlineStore, useOnlineState } from '../online/onlineStore';

export function JoinRoomPanel() {
  const online = useOnlineState();
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  const connecting = online.status === 'CONNECTING';

  // A dropped socket may never acknowledge the pending join.
  if (joining && online.status !== 'CONNECTED') {
    setJoining(false);
    setError(online.error ?? 'Online service is not connected.');
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (joining || connecting) return;
    const roomCode = code.trim();
    if (roomCode.length < 4 || roomCode.length > 12) {
      setError('Enter a room code of 4–12 characters.');
      return;
    }
    if (online.status !== 'CONNECTED' || !online.user) {
      setError(online.error ?? 'Online service is not connected.');
      return;
    }
    setError('');
    setJoining(true);
    try {
      const room = await onlineStore.joinRoomByCode(roomCode);
      if (!room) setError(onlineStore.getState().error ?? 'Unable to join room.');
    } finally {
      setJoining(false);
    }
  }

  return (
    <form className="lobby-join" aria-label="Join a room" onSubmit={handleSubmit}>
      <h2>JOIN A ROOM</h2>
      <div className="lobby-join-controls">
        <input
          aria-label="Room code"
          placeholder="Room code"
          autoComplete="off"
          spellCheck={false}
          required
          disabled={joining}
          value={code}
          onChange={(event) => {
            setCode(event.target.value.toUpperCase());
            setError('');
          }}
          data-testid="online-room-code-input"
        />
        <button type="submit" disabled={joining || connecting} data-testid="online-room-join-btn">
          {joining ? 'Joining…' : connecting ? 'Connecting…' : 'Enter Room'}
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
    </form>
  );
}
