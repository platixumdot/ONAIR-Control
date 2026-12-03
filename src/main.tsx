import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import ReactMarkdown from 'react-markdown';
import {
  MantineProvider,
  AppShell,
  Group,
  Stack,
  Text,
  Title,
  Button,
  Paper,
  Badge,
  SimpleGrid,
  TextInput,
  PasswordInput,
  ColorInput,
  Select,
  Divider,
  ActionIcon,
  ThemeIcon,
  Modal,
  Switch,
} from '@mantine/core';
import {
  IconBroadcast,
  IconUsers,
  IconSettings,
  IconRefresh,
  IconPlayerPlay,
  IconPlayerStop,
  IconTrash,
  IconLayoutGrid,
  IconDeviceMobile,
  IconQrcode,
  IconMessageCircle,
} from '@tabler/icons-react';
import QRCode from 'qrcode';
import '@mantine/core/styles.css';
import './styles.css';
import { getSceneBadgeState } from './sceneState';

type Person = { id: string; name: string; role: string; company?: string; color: string; initials: string };
type InputSource = { name: string; kind: string; muted: boolean };
type PhoneCamera = { id: string; name: string; connected: boolean };
type AirPlayStatus = { available: boolean; running: boolean; connected: boolean; videoStreaming: boolean; deviceName: string | null; error: string | null };
type State = {
  obs: { url: string; password: string };
  branding: { primary: string; show: string };
  people: Person[];
  lowerThird: Person | null;
  lowerThirdVisible: boolean;
  countdown: { endsAt: number | null; visible: boolean; title: string };
};
type Runtime = {
  connected: boolean;
  scenes: { name: string }[];
  musicInputs: string[];
  inputSources: InputSource[];
  program: string | null;
  preview: string | null;
  streaming: boolean;
  recording: boolean;
  streamTimecode: string;
  studioMode: boolean;
  lastError: string | null;
};
type Feed = { state: State; runtime: Runtime; s: State; phoneCameras: PhoneCamera[]; airplay: AirPlayStatus; chatGraphic: { visible: boolean; channel: string; height: 'normal' | 'half' | 'full' } };
type Banner = { visible: boolean; headline: string; detail: string };

const api = async (action: string, payload: object = {}) => {
  const r = await fetch('/api/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, payload }),
  });

  const d = await r.json();
  if (!r.ok) throw Error(d.error);
  return d;
};

const fmt = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

function useFeed() {
  const [d, setD] = useState<Feed | null>(null);

  useEffect(() => {
    const normalize = (x: Omit<Feed, 's'>) => setD({ ...x, s: x.state });

    fetch('/api/state')
      .then((r) => r.json())
      .then(normalize);

    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${protocol}://${location.host}/ws`);
    socket.onmessage = (event) => normalize(JSON.parse(event.data));
    return () => {
      socket.close();
    };
  }, []);

  return d;
}

function RollingTime({ value }: { value: string }) {
  const old = useRef(value);
  const [previous, setPrevious] = useState(value);

  useEffect(() => {
    setPrevious(old.current);
    old.current = value;
  }, [value]);

  return (
    <span className="rolling-time">
      {value.split('').map((digit, index) =>
        digit === ':' ? (
          <em key={index}>:</em>
        ) : (
          <span className="digit-slot" key={index}>
            {previous[index] === digit ? (
              <b>{digit}</b>
            ) : (
              <>
                <i>{previous[index]}</i>
                <b>{digit}</b>
              </>
            )}
          </span>
        )
      )}
    </span>
  );
}

function Overlay() {
  const d = useFeed();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    document.documentElement.classList.add('overlay-document');
    const i = setInterval(() => setNow(Date.now()), 250);
    return () => {
      document.documentElement.classList.remove('overlay-document');
      clearInterval(i);
    };
  }, []);

  if (!d) return null;

  const s = d.state;

  if (location.pathname.endsWith('/chat')) {
    return <div className="overlay-canvas">{d.chatGraphic?.visible && d.chatGraphic.channel && <ChatOverlay channel={d.chatGraphic.channel} height={d.chatGraphic.height} />}</div>;
  }

  if (location.pathname.endsWith('countdown')) {
    const secs = Math.max(0, Math.ceil(((s.countdown.endsAt || Date.now()) - now) / 1000));

    return (
      <div className={'starting-soon ' + (!s.countdown.visible ? 'hidden' : '')}>
        <div className="starting-glow" />
        <div className="starting-content">
          <span className="starting-kicker">{s.branding.show || 'LIVE PRODUCTION'}</span>
          <h1>
            STARTING
            <br />
            <i>SOON</i>
          </h1>
          <div className="starting-rule" />
          <p>{s.countdown.title}</p>
          <RollingTime value={fmt(secs)} />
        </div>
      </div>
    );
  }

  const p = s.lowerThird;
  return (
    <div className={'overlay-canvas ' + (!s.lowerThirdVisible ? 'hidden' : '')}>
      {p && (
        <div className="lower-third broadcast">
          <span style={{ background: p.color }}>{p.initials}</span>
          <div>
            <b>{p.name}</b>
            <small>{p.role}</small>
          </div>
        </div>
      )}
    </div>
  );
}

type OverlayChatMessage = { id: string; name: string; color: string; text: string; badges: string[]; emotes: { start: number; end: number; id: string }[] };
type BadgeSet = { set_id: string; versions: { id: string; image_url_1x: string; title: string }[] };

function ChatOverlay({ channel, height }: { channel: string; height: 'normal' | 'half' | 'full' }) {
  const [messages, setMessages] = useState<OverlayChatMessage[]>([]);
  const [badgeImages, setBadgeImages] = useState<Record<string, { url: string; title: string }>>({});
  useEffect(() => {
    setMessages([]);
    setBadgeImages({});
    let active = true;
    let channelBadgesRequested = false;
    const loadBadges = async (url: string) => {
      try {
        const response = await fetch(url);
        if (!response.ok) return;
        const sets: BadgeSet[] = await response.json();
        if (!active || !Array.isArray(sets)) return;
        const images: Record<string, { url: string; title: string }> = {};
        for (const set of sets) for (const version of set.versions || []) {
          if (/^https:\/\/static-cdn\.jtvnw\.net\//.test(version.image_url_1x)) images[`${set.set_id}/${version.id}`] = { url: version.image_url_1x, title: version.title || set.set_id };
        }
        setBadgeImages((old) => ({ ...old, ...images }));
      } catch { /* Chat remains available if badge data cannot be loaded. */ }
    };
    void loadBadges('https://api.ivr.fi/v2/twitch/badges/global');
    let retry: ReturnType<typeof setTimeout>;
    let socket: WebSocket;
    const connect = () => {
      socket = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
      socket.onopen = () => {
        socket.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
        socket.send('PASS SCHMOOPIIE');
        socket.send(`NICK justinfan${Math.floor(Math.random() * 80000000 + 10000000)}`);
        socket.send(`JOIN #${channel}`);
      };
      socket.onmessage = (event) => {
        for (const line of String(event.data).split('\r\n')) {
          if (line.startsWith('PING')) { socket.send(line.replace('PING', 'PONG')); continue; }
          const match = line.match(/^@([^ ]+) :([^!]+)![^ ]+ PRIVMSG #[^ ]+ :(.+)$/);
          if (!match) continue;
          const tags = Object.fromEntries(match[1].split(';').map((part) => { const i = part.indexOf('='); return [part.slice(0, i), part.slice(i + 1)]; }));
          if (!channelBadgesRequested && /^\d+$/.test(tags['room-id'] || '')) {
            channelBadgesRequested = true;
            void loadBadges(`https://api.ivr.fi/v2/twitch/badges/channel?channel=${tags['room-id']}`);
          }
          const emotes = (tags.emotes || '').split('/').flatMap((entry) => {
            const [id, positions] = entry.split(':');
            if (!positions || !/^\d+$/.test(id)) return [];
            return positions.split(',').map((position) => { const [start, end] = position.split('-').map(Number); return { id, start, end }; }).filter((item) => Number.isInteger(item.start) && Number.isInteger(item.end));
          }).sort((a, b) => a.start - b.start);
          const message = { id: tags.id || `${Date.now()}-${Math.random()}`, name: tags['display-name'] || match[2], color: /^#[0-9a-f]{6}$/i.test(tags.color) ? tags.color : '#55e6d3', text: match[3], badges: (tags.badges || '').split(',').filter(Boolean), emotes };
          setMessages((old) => [...old, message].slice(-100));
        }
      };
      socket.onclose = () => { if (active) retry = setTimeout(connect, 5000); };
      socket.onerror = () => socket.close();
    };
    connect();
    return () => { active = false; clearTimeout(retry); socket?.close(); };
  }, [channel]);
  return <div className={`chat-overlay-messages chat-overlay-${height || 'normal'}`}>{messages.map((message) => {
    const chars = Array.from(message.text);
    let cursor = 0;
    const parts: React.ReactNode[] = [];
    for (const emote of message.emotes) {
      if (emote.start < cursor || emote.end >= chars.length) continue;
      parts.push(chars.slice(cursor, emote.start).join(''));
      parts.push(<img key={`${emote.id}-${emote.start}`} src={`https://static-cdn.jtvnw.net/emoticons/v2/${emote.id}/default/dark/1.0`} alt={chars.slice(emote.start, emote.end + 1).join('')} />);
      cursor = emote.end + 1;
    }
    parts.push(chars.slice(cursor).join(''));
    return <div className="chat-overlay-line" key={message.id}>{message.badges.map((badge) => badgeImages[badge] && <img className="chat-user-badge" key={badge} src={badgeImages[badge].url} alt={badgeImages[badge].title} title={badgeImages[badge].title} />)}<span style={{ color: message.color }}>{message.name}:</span> {parts}</div>;
  })}</div>;
}

function PhoneCameraSource({ cameraId }: { cameraId: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [hasSignal, setHasSignal] = useState(false);

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | null = null;
    let peer: RTCPeerConnection | null = null;
    let reconnectTimer: number | undefined;
    let pendingCandidates: RTCIceCandidateInit[] = [];

    const closePeer = () => {
      peer?.close();
      peer = null;
      pendingCandidates = [];
      if (video.current) video.current.srcObject = null;
      setHasSignal(false);
    };

    const connect = () => {
      if (stopped) return;
      const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
      const currentSocket = new WebSocket(`${protocol}://${location.host}/ws?role=viewer&session=${encodeURIComponent(cameraId)}`);
      socket = currentSocket;
      currentSocket.onopen = () => currentSocket.send(JSON.stringify({ type: 'viewer-ready' }));
      currentSocket.onmessage = async (event) => {
        const message = JSON.parse(event.data);
        if (message.type === 'peer-disconnected') {
          closePeer();
          return;
        }
        if (message.type === 'offer') {
          peer?.close();
          peer = null;
          if (video.current) video.current.srcObject = null;
          setHasSignal(false);
          const connection = new RTCPeerConnection({ iceServers: [] });
          peer = connection;
          connection.ontrack = (trackEvent) => {
            const stream = trackEvent.streams[0] || new MediaStream([trackEvent.track]);
            if (video.current) video.current.srcObject = stream;
            setHasSignal(true);
          };
          connection.onicecandidate = (candidateEvent) => {
            if (candidateEvent.candidate && currentSocket.readyState === WebSocket.OPEN) {
              currentSocket.send(JSON.stringify({ type: 'candidate', candidate: candidateEvent.candidate }));
            }
          };
          connection.onconnectionstatechange = () => {
            if (connection.connectionState === 'failed' || connection.connectionState === 'disconnected' || connection.connectionState === 'closed') {
              setHasSignal(false);
            }
          };
          await connection.setRemoteDescription(message.description);
          for (const candidate of pendingCandidates) await connection.addIceCandidate(candidate);
          pendingCandidates = [];
          const answer = await connection.createAnswer();
          await connection.setLocalDescription(answer);
          currentSocket.send(JSON.stringify({ type: 'answer', description: connection.localDescription }));
        } else if (message.type === 'candidate' && message.candidate) {
          if (peer?.remoteDescription) await peer.addIceCandidate(message.candidate);
          else pendingCandidates.push(message.candidate);
        }
      };
      currentSocket.onclose = () => {
        if (socket === currentSocket) socket = null;
        closePeer();
        if (!stopped) reconnectTimer = window.setTimeout(connect, 2000);
      };
      currentSocket.onerror = () => currentSocket.close();
    };

    void connect();
    return () => {
      stopped = true;
      window.clearTimeout(reconnectTimer);
      socket?.close();
      closePeer();
    };
  }, [cameraId]);

  return (
    <div className="phone-camera-source">
      <video ref={video} autoPlay playsInline />
      {!hasSignal && (
        <div className="phone-camera-no-signal" role="status" aria-label="No signal">
          <div className="phone-camera-test-bars" />
          <div className="phone-camera-static" />
          <div className="phone-camera-static-band" />
          <span>NO SIGNAL</span>
        </div>
      )}
    </div>
  );
}

function App() {
  const d = useFeed();
  const [page, setPage] = useState<'live' | 'people' | 'settings'>('live');
  const [healthEnabled, setHealthEnabled] = useState(() => localStorage.getItem('healthScoreEnabled') !== 'false');

  const changeHealthEnabled = (enabled: boolean) => {
    setHealthEnabled(enabled);
    localStorage.setItem('healthScoreEnabled', String(enabled));
  };

  if (!d) return <div className="app-loading">Lade Control Center...</div>;

  return (
    <MantineProvider forceColorScheme="dark" theme={{ primaryColor: 'blue', fontFamily: 'Manrope, sans-serif' }}>
      <AppShell header={{ height: 66 }} navbar={{ width: 214, breakpoint: 'sm' }} padding="lg">
        <AppShell.Header className="app-header">
          <Group h="100%" px="xl" justify="space-between">
            <Group>
              <ThemeIcon color="blue">
                <IconBroadcast size={18} />
              </ThemeIcon>
              <Text fw={800}>ONAIR CONTROL</Text>
            </Group>
            <Badge color={d.runtime.connected ? 'teal' : 'red'}>
              {d.runtime.connected ? '● OBS CONNECTED' : '● OBS OFFLINE'}
            </Badge>
          </Group>
        </AppShell.Header>

        <AppShell.Navbar p="sm" className="app-nav">
          <Stack>
            <Button variant={page === 'live' ? 'light' : 'subtle'} leftSection={<IconLayoutGrid size={16} />} onClick={() => setPage('live')}>
              Live Production
            </Button>
            <Button variant={page === 'people' ? 'light' : 'subtle'} leftSection={<IconUsers size={16} />} onClick={() => setPage('people')}>
              People
            </Button>
            <Button variant={page === 'settings' ? 'light' : 'subtle'} leftSection={<IconSettings size={16} />} onClick={() => setPage('settings')}>
              Settings
            </Button>
          </Stack>
        </AppShell.Navbar>

        <AppShell.Main>
          <VersionInfo showSettings={page === 'settings'} />
          {page === 'live' ? <Live d={d} healthEnabled={healthEnabled} /> : page === 'people' ? <People s={d.state} /> : <Settings s={d.state} healthEnabled={healthEnabled} onHealthChange={changeHealthEnabled} />}
        </AppShell.Main>
      </AppShell>
    </MantineProvider>
  );
}

type ReleaseInfo = { version: string; url: string };

function compareVersions(a: string, b: string): number | null {
  const parse = (value: string) => value.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9a-z.-]+))?$/i);
  const left = parse(a); const right = parse(b);
  if (!left || !right) return null;
  for (let i = 1; i <= 3; i++) { const diff = Number(left[i]) - Number(right[i]); if (diff) return diff; }
  if (!left[4] || !right[4]) return left[4] === right[4] ? 0 : left[4] ? -1 : 1;
  const l = left[4].toLowerCase().split('.'); const r = right[4].toLowerCase().split('.');
  for (let i = 0; i < Math.max(l.length, r.length); i++) {
    if (l[i] === undefined || r[i] === undefined) return l[i] === r[i] ? 0 : l[i] === undefined ? -1 : 1;
    if (l[i] === r[i]) continue;
    const ln = /^\d+$/.test(l[i]); const rn = /^\d+$/.test(r[i]);
    if (ln && rn) return Number(l[i]) - Number(r[i]);
    if (ln !== rn) return ln ? -1 : 1;
    return l[i] < r[i] ? -1 : 1;
  }
  return 0;
}

function VersionInfo({ showSettings }: { showSettings: boolean }) {
  const [info, setInfo] = useState<{ version: string; changelog: string } | null>(null);
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [status, setStatus] = useState('Versionsinformationen werden geladen …');
  const [modal, setModal] = useState(false);
  const [checking, setChecking] = useState(false);
  const check = async (version: string, notify: boolean) => {
    setChecking(true);
    try {
      const response = await fetch('https://api.github.com/repos/platixumdot/ONAIR-Control/releases?per_page=100');
      if (!response.ok) throw new Error('GitHub ist derzeit nicht erreichbar.');
      const data: { tag_name: string; html_url: string; draft: boolean }[] = await response.json();
      const newer = data.filter((item) => !item.draft && typeof item.tag_name === 'string' && (compareVersions(item.tag_name, version) ?? 0) > 0 && /^https:\/\/github\.com\/platixumdot\/ONAIR-Control\/releases\//i.test(item.html_url)).sort((a, b) => compareVersions(b.tag_name, a.tag_name) || 0)[0];
      if (newer) {
        setRelease({ version: newer.tag_name, url: newer.html_url });
        setStatus(`Neue Version verfügbar: ${newer.tag_name}`);
        const key = `onair-notified-release-${newer.tag_name.toLowerCase()}`;
        if (notify && !localStorage.getItem(key)) { setModal(true); localStorage.setItem(key, 'true'); }
      } else { setRelease(null); setStatus('Keine neuere GitHub-Version gefunden.'); }
    } catch { setStatus('Update-Prüfung fehlgeschlagen. Bitte Internetverbindung oder GitHub prüfen.'); }
    finally { setChecking(false); }
  };
  useEffect(() => {
    fetch('/api/version').then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((result) => { setInfo(result); void check(result.version, true); }).catch(() => setStatus('Versionsinformationen konnten nicht geladen werden.'));
  }, []);
  return <>
    <Modal opened={modal} onClose={() => setModal(false)} title="Neue Version verfügbar" centered>
      <Text mb="md">ONAir Control {release?.version} ist auf GitHub verfügbar.</Text>
      {release && <Button component="a" href={release.url} target="_blank" rel="noopener noreferrer">Release ansehen</Button>}
    </Modal>
    {showSettings && <Stack className="dashboard" mb="lg"><Paper p="lg" withBorder>
      <Group justify="space-between" mb="sm"><div><Text fw={700}>ONAir Control</Text><Text size="sm" c="dimmed">Installierte Version: {info ? `v${info.version}` : 'Nicht verfügbar'}</Text></div><Badge color={release ? 'teal' : 'gray'}>{release ? 'Update verfügbar' : 'Version'}</Badge></Group>
      <Text size="sm" mb="sm">{status}</Text><Group><Button variant="default" size="xs" disabled={!info} loading={checking} onClick={() => info && void check(info.version, false)}>Nach Updates suchen</Button>{release && <Button size="xs" component="a" href={release.url} target="_blank" rel="noopener noreferrer">Release ansehen</Button>}</Group>
      {info && <details className="version-changelog-details"><summary>Changelog anzeigen</summary><div className="version-changelog"><ReactMarkdown>{info.changelog}</ReactMarkdown></div></details>}
    </Paper></Stack>}
  </>;
}

function Live({ d, healthEnabled }: { d: Feed; healthEnabled: boolean }) {
  const { state: s, runtime: r } = d;
  const [targetScene, setTargetScene] = useState('');
  const [sourceKind, setSourceKind] = useState<string | null>(null);
  const [sourceError, setSourceError] = useState('');
  const [sourceNotice, setSourceNotice] = useState('');
  const [addingSource, setAddingSource] = useState(false);
  const activeScene = r.studioMode ? r.preview || r.program : r.program;
  const sceneListKey = r.scenes.map((item) => item.name).join('\0');
  const lastActiveScene = useRef<string | null>(null);

  useEffect(() => {
    const activeSceneChanged = lastActiveScene.current !== activeScene;
    lastActiveScene.current = activeScene;
    if (activeScene && activeSceneChanged) {
      setTargetScene(activeScene);
      return;
    }
    setTargetScene((current) =>
      r.scenes.some((item) => item.name === current) ? current : activeScene || r.scenes[0]?.name || ''
    );
  }, [activeScene, sceneListKey]);

  const act = (a: string, p?: object) => api(a, p);
  const setProgramScene = (sceneName: string) => act('program', { scene: sceneName });
  const setPreviewScene = (sceneName: string) => act('preview', { scene: sceneName });
  const takeScene = () => act('take');
  const addBrowserSource = async () => {
    if (!targetScene || !sourceKind) {
      setSourceError('Bitte zuerst eine Zielszene und eine Quelle auswählen.');
      return;
    }
    setAddingSource(true);
    setSourceError('');
    setSourceNotice('');
    try {
      await api('addBrowserSource', { scene: targetScene, kind: sourceKind, baseUrl: location.origin });
      setSourceNotice(`Browser-Quelle wurde der Szene „${targetScene}“ hinzugefügt bzw. aktiviert.`);
    } catch (error) {
      setSourceError(error instanceof Error ? error.message : 'Browser-Quelle konnte nicht hinzugefügt werden.');
    } finally {
      setAddingSource(false);
    }
  };

  return (
    <Stack className="dashboard" gap="lg">
      <Group justify="space-between">
        <div>
          <Text size="xs" c="dimmed">LIVE PRODUCTION</Text>
          <Title order={2}>Control Room</Title>
        </div>
        <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={() => act('refresh')}>
          Synchronisieren
        </Button>
      </Group>

      {healthEnabled && <Paper p="lg" withBorder>
        <Group justify="space-between">
          <Text fw={700}>Stream Health</Text>
          <Badge color={!r.connected || r.lastError ? 'red' : r.streaming ? 'teal' : 'yellow'}>
            {!r.connected ? 'OBS offline' : r.lastError ? 'Warnung' : r.streaming ? 'Live' : 'Bereit'}
          </Badge>
        </Group>
        <Text size="sm" mt="sm">{!r.connected ? 'Verbinde OBS in den Einstellungen, um den Stream zu überwachen.' : r.lastError ? `OBS meldet: ${r.lastError}` : r.streaming ? 'OBS ist verbunden und der Stream läuft.' : 'OBS ist verbunden. Starte den Stream, sobald du bereit bist.'}</Text>
        <Text size="xs" c="dimmed" mt="xs">Technischer Status anhand der OBS-Verbindung. Chat-Aktivität und Zuschauertrend sind derzeit nicht verfügbar.</Text>
      </Paper>}

      <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }}>
        {[
          ['PROGRAM', r.program || '--'],
          ['PREVIEW', r.preview || 'DIRECT'],
          ['STREAM', r.streaming ? `LIVE · ${r.streamTimecode}` : 'OFFLINE'],
          ['RECORDING', r.recording ? 'ACTIVE' : 'OFF'],
        ].map((x) => (
          <Paper key={x[0]} p="md" withBorder className="metric">
            <Text size="xs" c="dimmed">{x[0]}</Text>
            <Text fw={700} c="blue">{x[1]}</Text>
          </Paper>
        ))}
      </SimpleGrid>

      <TwitchChat />
      <ChatGraphicControl graphic={d.chatGraphic} />

      <Group>
        <Button
          color={r.streaming ? 'red' : 'teal'}
          disabled={!r.connected}
          leftSection={r.streaming ? <IconPlayerStop size={16} /> : <IconPlayerPlay size={16} />}
          onClick={() => act('stream')}
        >
          {r.streaming ? 'Stream stoppen' : 'Stream starten'}
        </Button>

        <Button variant="default" disabled={!r.connected} onClick={() => act('record')}>
          {r.recording ? 'Aufnahme stoppen' : 'Aufnahme starten'}
        </Button>

        {r.studioMode && (
          <Button variant="filled" color="blue" disabled={!r.connected || !r.preview} onClick={takeScene}>
            Take
          </Button>
        )}
      </Group>

      <Paper p="lg" withBorder>
        <Text fw={700} mb="md">OBS Szenen</Text>
        <div className="obs-scenes">
          {r.scenes.map((x) => {
            const state = getSceneBadgeState(x.name, r.program, r.preview);
            return (
              <div key={x.name} className={'obs-scene ' + state}>
                <button
                  type="button"
                  className="obs-scene-main"
                  onClick={() => (r.studioMode ? setPreviewScene(x.name) : setProgramScene(x.name))}
                >
                  <IconBroadcast size={18} />
                  <b>{x.name}</b>
                  <small>{state === 'program' ? 'PROGRAM' : state === 'preview' ? 'VORSCHAU' : 'SCENE'}</small>
                </button>
                <button type="button" onClick={() => setProgramScene(x.name)}>
                  Live
                </button>
              </div>
            );
          })}
        </div>
      </Paper>

      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        <LiveTools s={s} r={r} />
        <Paper p="lg" withBorder>
          <Text fw={700}>OBS Browser Sources</Text>
          <Select
            mt="sm"
            label="Szene, in die eingefügt wird"
            data={r.scenes.map((item) => item.name)}
            value={targetScene || null}
            onChange={(value) => setTargetScene(value || '')}
            placeholder="OBS-Szene auswählen"
          />
          <Text size="xs" c="dimmed" mt={4}>
            Aktuelle OBS-Szene: {activeScene || 'Keine aktive Szene'}
          </Text>
          <Button
            mt="xs"
            size="xs"
            variant="subtle"
            disabled={!activeScene}
            onClick={() => activeScene && setTargetScene(activeScene)}
          >
            Aktuelle OBS-Szene als Ziel verwenden
          </Button>
          <Select
            mt="sm"
            label="Quelle"
            data={[
              { value: 'countdown', label: 'Starting Soon' },
              { value: 'info-banner', label: 'Info Banner' },
              { value: 'chat', label: 'Chat Live Grafik' },
              { value: 'lower-third', label: 'Lower Third' },
            ]}
            value={sourceKind}
            onChange={setSourceKind}
            placeholder="Browser-Quelle auswählen"
          />
          <Button mt="sm" fullWidth loading={addingSource} disabled={!targetScene || !sourceKind || !r.connected} onClick={addBrowserSource}>
            Browser-Source anlegen
          </Button>
          {sourceError && <Text c="red" size="sm" mt="xs">{sourceError}</Text>}
          {sourceNotice && <Text c="teal" size="sm" mt="xs">{sourceNotice}</Text>}
        </Paper>
      </SimpleGrid>
      <PhoneCamerasPanel cameras={d.phoneCameras} scene={targetScene} connected={r.connected} />
      <AirPlayPanel status={d.airplay} scene={targetScene} obsConnected={r.connected} />
    </Stack>
  );
}

function ChatGraphicControl({ graphic }: { graphic: Feed['chatGraphic'] }) {
  const [channel, setChannel] = useState(() => localStorage.getItem('twitchChatChannel') || '');
  const [error, setError] = useState('');
  const [height, setHeight] = useState<'normal' | 'half' | 'full'>(graphic?.height || 'normal');
  const send = async (visible: boolean, selectedHeight = height) => {
    try {
      const response = await fetch('/api/chat-graphic', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visible, channel, height: selectedHeight }) });
      if (!response.ok) throw new Error((await response.json()).error || 'Grafik konnte nicht aktualisiert werden.');
      setError('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Grafik konnte nicht aktualisiert werden.'); }
  };
  return <Paper p="lg" withBorder className="chat-graphic-control">
    <Group justify="space-between" mb="md"><div><Text fw={700}>Chat Live Grafik</Text><Text size="sm" c="dimmed">Zeigt den laufenden Twitch-Chat im Stream</Text></div><Badge color={graphic?.visible ? 'teal' : 'gray'}>{graphic?.visible ? 'Eingeblendet' : 'Ausgeblendet'}</Badge></Group>
    <Stack gap="sm"><TextInput label="Twitch-Kanalname" placeholder="Kanalname" value={channel} maxLength={25} onChange={(event) => setChannel(event.currentTarget.value)} /><Select label="Chat-Höhe" value={height} allowDeselect={false} data={[{ value: 'normal', label: 'Normal' }, { value: 'half', label: 'Halber Bildschirm' }, { value: 'full', label: 'Ganzer Bildschirm' }]} onChange={(value) => { if (value === 'normal' || value === 'half' || value === 'full') { setHeight(value); if (graphic?.visible) void send(true, value); } }} /><Group><Button onClick={() => void send(true)}>Einblenden</Button><Button variant="default" onClick={() => void send(false)}>Ausblenden</Button></Group>{error && <Text c="red" size="sm">{error}</Text>}<Text size="xs" c="dimmed">Füge unter „OBS Browser Sources“ die Quelle „Chat Live Grafik“ hinzu. Das transparente Overlay benötigt Internet.</Text></Stack>
  </Paper>;
}

function TwitchChat() {
  const [channel, setChannel] = useState(() => localStorage.getItem('twitchChatChannel') || '');
  const [input, setInput] = useState(channel);
  const [error, setError] = useState('');
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const connect = (event: React.FormEvent) => {
    event.preventDefault();
    const name = input.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_]{1,25}$/.test(name)) {
      setError('Bitte einen gültigen Twitch-Kanalnamen eingeben.');
      return;
    }
    setError('');
    setInput(name);
    setChannel(name);
    localStorage.setItem('twitchChatChannel', name);
  };

  const disconnect = () => {
    setChannel('');
    setInput('');
    setError('');
    localStorage.removeItem('twitchChatChannel');
  };

  return <Paper p="lg" withBorder className="twitch-chat-panel">
    <Group justify="space-between" mb="md">
      <Group gap="sm">
        <ThemeIcon size="lg" radius="md" variant="light" color="violet"><IconMessageCircle size={21} /></ThemeIcon>
        <div><Text fw={700}>Stream-Chat</Text><Text size="xs" c="dimmed">Deine Community im Blick</Text></div>
      </Group>
      <Badge color={!online ? 'red' : channel ? 'violet' : 'gray'} variant="light">{!online ? 'Offline' : channel ? `#${channel}` : 'Nicht verbunden'}</Badge>
    </Group>
    <form onSubmit={connect}>
      <Group align="end">
        <TextInput label="Twitch-Kanalname" placeholder="Kanalname" value={input} onChange={(event) => setInput(event.currentTarget.value)} error={error} disabled={!online} />
        <Button type="submit" disabled={!online}>Verbinden</Button>
        {channel && <Button variant="default" onClick={disconnect}>Trennen</Button>}
      </Group>
    </form>
    {!online ? <div className="twitch-chat-empty"><IconMessageCircle size={28} /><Text fw={600}>Keine Netzwerkverbindung</Text><Text size="sm" c="dimmed">Der Chat wird wieder geladen, sobald die Verbindung zurück ist.</Text></div> : channel ? <iframe className="twitch-chat-frame" title={`Twitch-Chat von ${channel}`} src={`https://www.twitch.tv/embed/${encodeURIComponent(channel)}/chat?parent=${encodeURIComponent(location.hostname)}&darkpopout`} /> : <div className="twitch-chat-empty"><IconMessageCircle size={28} /><Text fw={600}>Hier erscheint dein Chat</Text><Text size="sm" c="dimmed">Gib oben deinen Twitch-Kanalnamen ein.</Text></div>}
    <Text size="xs" c="dimmed" mt="sm">Zum Schreiben musst du bei Twitch angemeldet sein. Der Kanalname wird in diesem Browser gespeichert.</Text>
  </Paper>;
}

function AirPlayPanel({ status, scene, obsConnected }: { status: AirPlayStatus; scene: string; obsConnected: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const run = async (action: 'startAirPlay' | 'stopAirPlay' | 'addAirPlaySource') => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api(action, action === 'addAirPlaySource' ? { scene } : {});
      if (action === 'addAirPlaySource') {
        setNotice(`Abgerundete AirPlay-Quelle wurde der OBS-Szene „${scene}“ hinzugefügt bzw. aktiviert.`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'AirPlay-Aktion konnte nicht ausgeführt werden.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper p="lg" withBorder>
      <Group justify="space-between" mb="sm">
        <Group gap="xs">
          <IconBroadcast size={19} />
          <Text fw={700}>AirPlay Screen Mirroring</Text>
        </Group>
        <Badge color={status.videoStreaming ? 'teal' : status.connected ? 'blue' : status.running ? 'blue' : 'gray'}>
          {status.videoStreaming ? 'Videostream aktiv' : status.connected ? 'AirPlay verbunden – warte auf Bildschirm' : status.running ? 'Bereit für AirPlay' : 'Empfänger aus'}
        </Badge>
      </Group>
      <Text size="sm" c="dimmed" mb="md">
        iPhone, iPad oder Mac ohne Zusatz-App verbinden. Das Display wird als OBS-Fensterquelle mit abgerundeten Ecken angelegt.
      </Text>
      <Group>
        {!status.running ? (
          <Button leftSection={<IconBroadcast size={16} />} loading={busy} onClick={() => run('startAirPlay')}>
            AirPlay-Empfänger starten
          </Button>
        ) : (
          <Button color="red" variant="light" loading={busy} onClick={() => run('stopAirPlay')}>
            Empfänger stoppen
          </Button>
        )}
        <Button
          variant="light"
          disabled={!status.videoStreaming || !scene || !obsConnected || busy}
          loading={busy}
          onClick={() => run('addAirPlaySource')}
        >
          Abgerundete OBS-Quelle hinzufügen
        </Button>
      </Group>
      <Text size="xs" c="dimmed" mt="sm">
        {status.videoStreaming
          ? 'GStreamer empfängt laufend Videoframes. Du kannst sie jetzt als abgerundete Quelle in OBS einfügen.'
          : status.connected
            ? 'Die AirPlay-Verbindung steht. Öffne auf dem Apple-Gerät das Kontrollzentrum bzw. die Menüleiste → Bildschirmsynchronisierung und starte die Übertragung deines Bildschirms.'
            : status.running
              ? 'Öffne auf dem Apple-Gerät das Kontrollzentrum bzw. die Menüleiste → Bildschirmsynchronisierung → „ONAir AirPlay“.'
              : 'Apple-Gerät und Produktionsrechner müssen im selben lokalen Netzwerk sein. Beim ersten Start kann Windows die Freigabe des lokalen Netzwerks abfragen.'}
      </Text>
      {status.deviceName && <Text size="xs" c="teal" mt="xs">Verbundenes Gerät: {status.deviceName}</Text>}
      {status.running && <Text size="xs" c="dimmed" mt="xs">Empfängerprotokoll: data/airplay.log</Text>}
      {!status.available && (
        <Text size="sm" c="yellow" mt="sm">
          Die native AirPlay-Komponente fehlt. Baue sie einmalig mit <code>npm run airplay:build</code>.
        </Text>
      )}
      {status.error && <Text size="sm" c="red" mt="xs">{status.error}</Text>}
      {error && <Text size="sm" c="red" mt="xs">{error}</Text>}
      {notice && <Text size="sm" c="teal" mt="xs">{notice}</Text>}
    </Paper>
  );
}

function PhoneCamerasPanel({ cameras, scene, connected }: { cameras: PhoneCamera[]; scene: string; connected: boolean }) {
  const [name, setName] = useState('');
  const [serverHost, setServerHost] = useState(location.hostname);
  const [pairing, setPairing] = useState<{ camera: Pick<PhoneCamera, 'id' | 'name'>; qr: string } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [addingCameraId, setAddingCameraId] = useState<string | null>(null);

  const showPairing = async (path: string, method: 'POST', payload: object): Promise<boolean> => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, host: serverHost.trim(), scheme: location.protocol }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'QR-Code konnte nicht erstellt werden.');
      const qr = await QRCode.toDataURL(result.pairingUrl, { width: 300, margin: 2 });
      setPairing({ camera: result.camera, qr });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QR-Code konnte nicht erstellt werden.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createCamera = async () => {
    if (!name.trim()) {
      setError('Bitte einen Namen für die Handykamera eingeben.');
      return;
    }
    if (await showPairing('/api/phone-cameras', 'POST', { name: name.trim() })) setName('');
  };

  const addCameraSource = async (camera: PhoneCamera) => {
    setAddingCameraId(camera.id);
    setError('');
    setNotice('');
    try {
      await api('addPhoneCameraSource', { cameraId: camera.id, scene, baseUrl: location.origin });
      setNotice(`Handykamera wurde der Szene „${scene}“ hinzugefügt bzw. aktiviert.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Handykamera-Quelle konnte nicht hinzugefügt werden.');
    } finally {
      setAddingCameraId(null);
    }
  };

  return (
    <>
      <Paper p="lg" withBorder>
        <Group justify="space-between" mb="sm">
          <Group gap="xs">
            <IconDeviceMobile size={19} />
            <Text fw={700}>Handykameras (Android)</Text>
          </Group>
          <Badge color="gray" variant="light">Gleiches WLAN/LAN erforderlich</Badge>
        </Group>
        <Text size="sm" c="dimmed" mb="md">
          Kamera per QR-Code mit der Android-App koppeln und als OBS-Quelle verwenden.
        </Text>
        <TextInput
          label="Server-IP oder Hostname für das Smartphone"
          placeholder="z. B. 192.168.1.25"
          value={serverHost}
          onChange={(event) => setServerHost(event.currentTarget.value)}
          mb="sm"
        />
        {(serverHost === 'localhost' || serverHost === '127.0.0.1') && (
          <Text c="yellow" size="sm" mb="sm">
            „{serverHost}“ funktioniert auf dem Handy nicht: Trage hier die LAN-IP des Rechners ein, auf dem ONAIR Control läuft.
          </Text>
        )}
        <Group align="end">
          <TextInput
            label="Kameraname"
            placeholder="z. B. Smartphone Bühne"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.currentTarget.value)}
            style={{ flex: 1 }}
          />
          <Button leftSection={<IconQrcode size={16} />} loading={busy} onClick={createCamera}>
            Kamera koppeln
          </Button>
        </Group>
        {error && <Text c="red" size="sm" mt="xs">{error}</Text>}
        {notice && <Text c="teal" size="sm" mt="xs">{notice}</Text>}
        {cameras.length > 0 && (
          <Stack gap="xs" mt="md">
            {cameras.map((camera) => (
              <Group key={camera.id} justify="space-between" p="xs" className="phone-camera-row">
                <Group gap="xs">
                  <Text size="sm" fw={600}>{camera.name}</Text>
                  <Badge color={camera.connected ? 'teal' : 'gray'}>{camera.connected ? 'Verbunden' : 'Offline'}</Badge>
                </Group>
                <Group gap="xs">
                  <Button
                    size="xs"
                    variant="default"
                    leftSection={<IconQrcode size={14} />}
                    loading={busy}
                    onClick={() => showPairing(`/api/phone-cameras/${encodeURIComponent(camera.id)}/pairing`, 'POST', {})}
                  >
                    QR-Code erneuern
                  </Button>
                  <Button
                    size="xs"
                    variant="light"
                    disabled={!scene || !connected}
                    loading={addingCameraId === camera.id}
                    onClick={() => addCameraSource(camera)}
                  >
                    OBS-Quelle hinzufügen
                  </Button>
                </Group>
              </Group>
            ))}
          </Stack>
        )}
      </Paper>

      <Modal opened={Boolean(pairing)} onClose={() => setPairing(null)} title={`„${pairing?.camera.name || ''}“ koppeln`} centered>
        {pairing && (
          <Stack align="center">
            <img src={pairing.qr} alt={`QR-Code zum Koppeln von ${pairing.camera.name}`} width={300} height={300} />
            <Text ta="center" size="sm">QR-Code in der ONAIR-Camera-App scannen. Smartphone und Produktionsrechner müssen im selben Netzwerk sein.</Text>
            <Text ta="center" size="xs" c="dimmed">Ein neuer QR-Code ersetzt den bisherigen Kopplungscode.</Text>
          </Stack>
        )}
      </Modal>
    </>
  );
}

function LiveTools({ s, r }: { s: State; r: Runtime }) {
  const [b, setB] = useState<Banner>({ visible: false, headline: '', detail: '' });
  const [music, setMusic] = useState('');
  const [inputName, setInputName] = useState('');
  const [activeId, setActiveId] = useState<string | null>(s.lowerThirdVisible ? s.lowerThird?.id || null : null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/banner')
      .then((x) => x.json())
      .then(setB);

    setMusic(r.musicInputs[0] || '');
    setInputName(r.inputSources[0]?.name || '');
    setActiveId(s.lowerThirdVisible ? s.lowerThird?.id || null : null);
  }, [r.musicInputs, r.inputSources, s.lowerThirdVisible, s.lowerThird?.id]);

  const lowerThird = async (id: string) => {
    setBusy(true);
    try {
      if (activeId === id) {
        await api('hideLowerThird');
        setActiveId(null);
      } else {
        await api('lowerThird', { personId: id });
        setActiveId(id);
      }
    } finally {
      setBusy(false);
    }
  };

  const hide = async () => {
    setBusy(true);
    try {
      await api('hideLowerThird');
      setActiveId(null);
    } finally {
      setBusy(false);
    }
  };

  const setBannerVisibility = async (visible: boolean) => {
    const payload = { ...b, visible };
    setB(payload);
    await fetch('/api/banner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  };

  const saveBanner = async (visible = b.visible) => {
    const payload = { ...b, visible };
    setB(payload);
    await fetch('/api/banner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  };

  const selectedInput = r.inputSources.find((x) => x.name === inputName) ?? null;

  return (
    <Paper p="lg" withBorder>
      <Text fw={700}>Live Graphics</Text>
      <Text size="xs" c="dimmed">Schnellsteuerung fuer die laufende Produktion</Text>
      <Divider my="md" />

      <Group justify="space-between">
        <Text fw={700} size="sm">Personen einblenden</Text>
        <Button size="compact-xs" variant="default" disabled={!activeId || busy} onClick={hide}>
          Alle ausblenden
        </Button>
      </Group>

      {s.people.map((p) => (
        <Group key={p.id} justify="space-between" className="quick-person">
          <Group gap="xs">
            <ThemeIcon size={25} radius="xl" style={{ background: p.color }}>
              {p.initials}
            </ThemeIcon>
            <div>
              <Text size="xs" fw={700}>{p.name}</Text>
              <Text size="xs" c="dimmed">{p.role}</Text>
            </div>
          </Group>

          <Button size="compact-xs" color={activeId === p.id ? 'red' : 'blue'} loading={busy} onClick={() => lowerThird(p.id)}>
            {activeId === p.id ? 'Ausblenden' : 'Einblenden'}
          </Button>
        </Group>
      ))}

      <Divider my="md" />
      <Text fw={700} size="sm">Starting Soon</Text>
      <Group grow mt="xs">
        <Button size="xs" onClick={() => api('countdown', { seconds: 300, visible: true })}>
          5 Min. starten
        </Button>
        <Button size="xs" variant="default" onClick={() => api('countdown', { visible: false })}>
          Ausblenden
        </Button>
      </Group>

      <Divider my="md" />
      <Text fw={700} size="sm">Info Banner</Text>
      <TextInput
        mt="xs"
        label="Überschrift"
        value={b.headline}
        onChange={(e) => setB((prev) => ({ ...prev, headline: e.target.value }))}
        placeholder="Zum Beispiel: Kurze technische Pause"
      />
      <TextInput
        mt="xs"
        label="Text"
        value={b.detail}
        onChange={(e) => setB((prev) => ({ ...prev, detail: e.target.value }))}
        placeholder="Wir sind gleich zurück."
      />
      <Group grow mt="xs">
        <Button size="xs" onClick={() => saveBanner(true)}>
          Einblenden
        </Button>
        <Button size="xs" variant="default" onClick={() => saveBanner(false)}>
          Ausblenden
        </Button>
      </Group>
      <Button size="xs" variant="subtle" fullWidth mt="xs" onClick={() => saveBanner(b.visible)}>
        Text speichern
      </Button>

      {r.musicInputs.length > 0 && (
        <>
          <Divider my="md" />
          <Text fw={700} size="sm">Musik</Text>
          <Select data={r.musicInputs} value={music} onChange={(v) => setMusic(v || '')} placeholder="Musikquelle" />
          <Group grow mt="xs">
            <Button size="xs" onClick={() => api('music', { input: music, mediaAction: 'PLAY_PAUSE' })}>
              Play/Pause
            </Button>
            <Button size="xs" variant="default" onClick={() => api('music', { input: music, mediaAction: 'STOP' })}>
              Stop
            </Button>
          </Group>
        </>
      )}

      {r.inputSources.length > 0 && (
        <>
          <Divider my="md" />
          <Group justify="space-between" align="center">
            <Text fw={700} size="sm">Mikrofone</Text>
            <Badge color={selectedInput?.muted ? 'gray' : 'teal'} variant={selectedInput?.muted ? 'light' : 'filled'}>
              {selectedInput ? (selectedInput.muted ? 'Stumm' : 'Aktiv') : 'Ausgewählt'}
            </Badge>
          </Group>

          <SimpleGrid cols={{ base: 1, sm: 2 }} mt="sm">
            {r.inputSources.map((src) => {
              const isSelected = inputName === src.name;
              const isMuted = src.muted;

              return (
                <Paper
                  key={src.name}
                  p="xs"
                  withBorder
                  radius="sm"
                  style={{
                    borderColor: isSelected ? '#4dabf7' : undefined,
                    background: isMuted ? '#1f252d' : '#17212e',
                  }}
                >
                  <Group justify="space-between" wrap="nowrap">
                    <Stack gap={4} style={{ minWidth: 0 }}>
                      <Text size="xs" c={isSelected ? 'blue' : 'dimmed'} fw={700} lineClamp={1}>
                        {src.name}
                      </Text>
                      <Badge size="xs" color={isMuted ? 'gray' : 'teal'} variant={isMuted ? 'light' : 'filled'}>
                        {isMuted ? 'Aus' : 'Ein'}
                      </Badge>
                    </Stack>

                    <Button
                      size="compact-xs"
                      color={isMuted ? 'teal' : 'red'}
                      variant={isSelected ? 'filled' : 'light'}
                      onClick={() => {
                        setInputName(src.name);
                        api('inputMute', { input: src.name, muted: !src.muted });
                      }}
                    >
                      {isMuted ? 'Unmute' : 'Mute'}
                    </Button>
                  </Group>
                </Paper>
              );
            })}
          </SimpleGrid>
        </>
      )}
    </Paper>
  );
}

function People({ s }: { s: State }) {
  const [f, setF] = useState({ name: '', role: '', company: '', color: '#1677ff' });

  return (
    <Stack className="dashboard">
      <Title order={2}>People</Title>
      <SimpleGrid cols={{ base: 1, lg: 3 }}>
        <Paper
          p="lg"
          withBorder
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            api('addPerson', f);
            setF({ name: '', role: '', company: '', color: '#1677ff' });
          }}
        >
          <Stack>
            <TextInput label="Name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <TextInput label="Rolle" required value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} />
            <TextInput label="Unternehmen" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} />
            <ColorInput label="Akzentfarbe" value={f.color} onChange={(x) => setF({ ...f, color: x })} />
            <Button type="submit">Person speichern</Button>
          </Stack>
        </Paper>

        <Stack className="people-list">
          {s.people.map((p) => (
            <Paper p="md" withBorder key={p.id}>
              <Group>
                <ThemeIcon radius="xl" style={{ background: p.color }}>
                  {p.initials}
                </ThemeIcon>
                <div style={{ flex: 1 }}>
                  <Text fw={700}>{p.name}</Text>
                  <Text size="xs" c="dimmed">{p.role}</Text>
                </div>
                <ActionIcon color="red" onClick={() => api('deletePerson', { id: p.id })}>
                  <IconTrash size={15} />
                </ActionIcon>
              </Group>
            </Paper>
          ))}
        </Stack>
      </SimpleGrid>
    </Stack>
  );
}

function Settings({ s, healthEnabled, onHealthChange }: { s: State; healthEnabled: boolean; onHealthChange: (enabled: boolean) => void }) {
  const [o, setO] = useState(s.obs);

  return (
    <Stack className="dashboard">
      <Title order={2}>Settings</Title>
      <Paper p="lg" withBorder>
        <Switch label="Stream Health anzeigen" description="Zeigt den technischen Stream-Status im Control Room an. Diese Einstellung gilt für diesen Browser." checked={healthEnabled} onChange={(event) => onHealthChange(event.currentTarget.checked)} />
      </Paper>
      <Paper
        p="lg"
        withBorder
        component="form"
        onSubmit={(e) => {
          e.preventDefault();
          api('connect', o);
        }}
      >
        <Stack>
          <TextInput label="OBS-Adresse" value={o.url} onChange={(e) => setO({ ...o, url: e.target.value })} />
          <PasswordInput label="Passwort" value={o.password} onChange={(e) => setO({ ...o, password: e.target.value })} />
          <Button type="submit">Mit OBS verbinden</Button>
        </Stack>
      </Paper>
    </Stack>
  );
}

const phoneCameraMatch = location.pathname.match(/^\/phone-camera\/([^/]+)$/);
createRoot(document.getElementById('root')!).render(
  phoneCameraMatch ? <PhoneCameraSource cameraId={decodeURIComponent(phoneCameraMatch[1])} /> :
    location.pathname.startsWith('/overlay/') ? <Overlay /> : <App />
);
