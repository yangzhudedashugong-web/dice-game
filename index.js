const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static('public'));
app.get('/', (req, res) => {
  res.send('Dice Game Server Running');
});

const rooms = new Map();

wss.on('connection', (ws) => {
  let currentRoom = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join' && msg.room) {
      currentRoom = String(msg.room).trim().slice(0, 20);
      if (!rooms.has(currentRoom)) {
        rooms.set(currentRoom, new Set());
      }
      rooms.get(currentRoom).add(ws);
      ws.send(JSON.stringify({ type: 'joined', room: currentRoom }));
      return;
    }

    if (msg.type === 'roll' && currentRoom && rooms.has(currentRoom)) {
      const dice = [
        Math.floor(Math.random() * 6) + 1,
        Math.floor(Math.random() * 6) + 1
      ];
      const payload = JSON.stringify({
        type: 'result',
        room: currentRoom,
        player: msg.player || '玩家',
        dice
      });
      for (const client of rooms.get(currentRoom)) {
        if (client.readyState === 1) {
          client.send(payload);
        }
      }
    }
  });

  ws.on('close', () => {
    if (currentRoom && rooms.has(currentRoom)) {
      rooms.get(currentRoom).delete(ws);
      if (rooms.get(currentRoom).size === 0) {
        rooms.delete(currentRoom);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('Server listening on port', PORT);
});
