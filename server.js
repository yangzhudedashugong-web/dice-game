const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static('public'));

const rooms = new Map();

function evaluate(vals, mode) {
    if (mode === 'niuniu') {
        const sumAll = vals.reduce((a, b) => a + b, 0);
        if (sumAll <= 10) return { score: 100, summary: `🐣 五小牛（总和${sumAll}）` };
        let bestNiu = -1;
        for (let i = 0; i < 5; i++) {
            for (let j = i + 1; j < 5; j++) {
                for (let k = j + 1; k < 5; k++) {
                    if ((vals[i] + vals[j] + vals[k]) % 10 === 0) {
                        const rem = [0, 1, 2, 3, 4].filter(x => x !== i && x !== j && x !== k);
                        const s2 = vals[rem[0]] + vals[rem[1]];
                        const nVal = (s2 % 10 === 0) ? 10 : (s2 % 10);
                        if (nVal > bestNiu) bestNiu = nVal;
                    }
                }
            }
        }
        if (bestNiu === -1) return { score: sumAll * 0.01, summary: `😵 没牛（总和${sumAll}）` };
        if (bestNiu === 10) return { score: 20, summary: `👑 牛牛（总和${sumAll}）` };
        const cn = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
        return { score: 10 + bestNiu, summary: `🐮 牛${cn[bestNiu]}（总和${sumAll}）` };
    }
    if (mode === 'showhand') {
        const cnt = {};
        vals.forEach(v => cnt[v] = (cnt[v] || 0) + 1);
        const groups = Object.entries(cnt)
            .map(([face, c]) => ({ face: Number(face), c }))
            .sort((a, b) => (b.c - a.c) || (b.face - a.face));
        const uniq = [...new Set(vals)].sort((a, b) => a - b).join('');
        const straight = uniq === '12345' || uniq === '23456';

        if (groups[0].c === 5) return { score: 800 + groups[0].face, summary: `👑 五条${groups[0].face}` };
        if (groups[0].c === 4) return { score: 700 + groups[0].face * 10 + groups[1].face, summary: `🔥 四条${groups[0].face}` };
        if (groups[0].c === 3 && groups[1].c === 2) return { score: 600 + groups[0].face * 10 + groups[1].face, summary: `葫芦 ${groups[0].face}带${groups[1].face}` };
        if (straight) return { score: 500 + Math.max(...vals), summary: `⚡ 顺子` };
        if (groups[0].c === 3) return { score: 400 + groups[0].face * 10, summary: `😎 三条${groups[0].face}` };
        if (groups[0].c === 2 && groups[1].c === 2) return { score: 300 + groups[0].face * 10 + groups[1].face, summary: `✌️ 两对${groups[0].face}&${groups[1].face}` };
        if (groups[0].c === 2) return { score: 200 + groups[0].face * 10, summary: `一对${groups[0].face}` };
        return { score: 100 + Math.max(...vals), summary: `散牌（最高${Math.max(...vals)}点）` };
    }
    const c = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    vals.forEach(v => c[v]++);
    let bestCount = 0, bestFace = 0;
    for (let f = 1; f <= 6; f++) {
        if (c[f] > bestCount || (c[f] === bestCount && f > bestFace)) {
            bestCount = c[f];
            bestFace = f;
        }
    }
    const sum = vals.reduce((a, b) => a + b, 0);
    return { score: bestCount * 100 + bestFace * 10 + sum, summary: `最多【${bestCount}个${bestFace}】（总和${sum}点）` };
}

wss.on('connection', (ws) => {
    let currentRoomId = 'default-room';

    ws.on('message', (raw) => {
        let msg;
        try { msg = JSON.parse(raw.toString()); } catch { return; }

        if (msg.type === 'join') {
            currentRoomId = msg.roomId || 'default-room';
            if (!rooms.has(currentRoomId)) {
                rooms.set(currentRoomId, {
                    clients: new Set(),
                    state: {
                        roundNum: 1, currentIdx: 0, mode: 'count',
                        diceVals: [1,2,3,4,5], lidOpen: false, shaking: false,
                        prevEval: null, prevPlayerName: '', revealedThisTurn: false,
                        verdictText: '待掀开', verdictClass: '', verdictMsg: '',
                        players: [
                            { name: '玩家1', avatar: '🐱', wins: 0, drinks: 0 },
                            { name: '玩家2', avatar: '🐶', wins: 0, drinks: 0 },
                            { name: '玩家3', avatar: '🦊', wins: 0, drinks: 0 }
                        ]
                    }
                });
            }
            rooms.get(currentRoomId).clients.add(ws);
            broadcast(currentRoomId);
        }

        const room = rooms.get(currentRoomId);
        if (!room) return;
        const st = room.state;

        if (msg.type === 'setup') {
            st.players = msg.players;
            st.mode = msg.mode;
            st.roundNum = 1; st.currentIdx = 0; st.prevEval = null; st.prevPlayerName = '';
            st.revealedThisTurn = false; st.lidOpen = false; st.shaking = false;
            st.verdictText = '待掀开'; st.verdictClass = '';
            st.verdictMsg = `本家是<strong>第一位</strong>！摇好掀开后，结果将作为<strong>下一家</strong>的对比基准。`;
            broadcast(currentRoomId);
        }

        if (msg.type === 'roll') {
            st.shaking = true; st.lidOpen = false; st.revealedThisTurn = false;
            st.verdictMsg = '摇骰中...';
            broadcast(currentRoomId);
            setTimeout(() => {
                st.shaking = false;
                st.diceVals = msg.diceVals;
                broadcast(currentRoomId);
            }, 900);
        }

        if (msg.type === 'lid') {
            st.lidOpen = msg.open;
            if (msg.open) {
                const curEval = evaluate(st.diceVals, st.mode);
                const curPlayer = st.players[st.currentIdx];
                if (st.prevEval) {
                    if (curEval.score > st.prevEval.score) {
                        st.verdictText = '🎉 本家胜！'; st.verdictClass = 'win';
                        st.verdictMsg = `【${curPlayer.name}】<strong>${curEval.summary}</strong> ＞ 上一家【${st.prevPlayerName}】<strong>...</strong> → <strong>赢！</strong>`;
                        if (!st.revealedThisTurn) {
                            curPlayer.wins += 1;
                            const p = st.players.find(x => x.name === st.prevPlayerName);
                            if (p) p.drinks += 1;
                        }
                    } else if (curEval.score < st.prevEval.score) {
                        st.verdictText = '💥 本家负！'; st.verdictClass = 'lose';
                        st.verdictMsg = `【${curPlayer.name}】<strong>${curEval.summary}</strong> ＜ 上一家【${st.prevPlayerName}】<strong>...</strong> → <strong>输！罚喝 1 杯</strong>`;
                        if (!st.revealedThisTurn) curPlayer.drinks += 1;
                    } else {
                        st.verdictText = '🤝 打平！'; st.verdictClass = 'draw';
                        st.verdictMsg = `【${curPlayer.name}】与上一家平局！`;
                    }
                } else {
                    st.verdictMsg = `【${curPlayer.name}】掀开：<strong>${curEval.summary}</strong>（本局首位基准）`;
                }

                if (!st.revealedThisTurn) {
                    st.prevEval = curEval;
                    st.prevPlayerName = curPlayer.name;
                    st.revealedThisTurn = true;
                }
            } else {
                st.verdictMsg = '骰盅已盖上';
            }
            broadcast(currentRoomId);
        }

        if (msg.type === 'nextPlayer') {
            st.currentIdx = (st.currentIdx + 1) % st.players.length;
            st.revealedThisTurn = false; st.lidOpen = false;
            st.verdictText = '待掀开'; st.verdictClass = '';
            st.verdictMsg = `上一家【${st.prevPlayerName}】。该【${st.players[st.currentIdx].name}】摇骰了！`;
            broadcast(currentRoomId);
        }

        if (msg.type === 'nextRound') {
            st.roundNum += 1; st.currentIdx = 0; st.prevEval = null; st.prevPlayerName = '';
            st.revealedThisTurn = false; st.lidOpen = false; st.shaking = false;
            st.verdictText = '待掀开'; st.verdictClass = '';
            st.verdictMsg = `新的一局开始！第${st.roundNum}局，【${st.players[0].name}】发起挑战！`;
            broadcast(currentRoomId);
        }
    });

    ws.on('close', () => {
        const room = rooms.get(currentRoomId);
        if (room) {
            room.clients.delete(ws);
            if (room.clients.size === 0) rooms.delete(currentRoomId);
        }
    });
});

function broadcast(roomId) {
    const room = rooms.get(roomId);
    if (!room) return;
    const data = JSON.stringify({ type: 'state', state: room.state });
    room.clients.forEach(c => { if (c.readyState === 1) c.send(data); });
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server running on port', PORT));
