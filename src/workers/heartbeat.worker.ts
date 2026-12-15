import {
  HEARTBEAT_INTERVAL_MS,
  type HeartbeatCommand,
  type HeartbeatTickMessage,
} from '../types/focus'

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<HeartbeatCommand>) => void) | null
  postMessage: (message: HeartbeatTickMessage) => void
}

let intervalId: ReturnType<typeof setInterval> | null = null

function sendTick() {
  workerScope.postMessage({ type: 'TICK', timestamp: Date.now() })
}

function stop() {
  if (intervalId !== null) {
    clearInterval(intervalId)
    intervalId = null
  }
}

workerScope.onmessage = (event) => {
  switch (event.data.type) {
    case 'START':
      stop()
      sendTick()
      intervalId = setInterval(sendTick, HEARTBEAT_INTERVAL_MS)
      break
    case 'STOP':
      stop()
      break
  }
}
