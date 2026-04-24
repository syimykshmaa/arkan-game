// ====================================
// АРКАН ТАРТЫШ - Сервер (server.js)
// Запуск: node server.js
// ====================================

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Отдаём статичные файлы из папки public
app.use(express.static(path.join(__dirname, 'public')));

// ====================================
// СОСТОЯНИЕ ИГРЫ
// ====================================

// Очередь ожидающих игроков
let waitingPlayer = null;

// Хранилище активных комнат
// { roomId: { players: [socketId1, socketId2], gameState: {...} } }
const rooms = {};

// Создаём новое состояние игры
function createGameState() {
  return {
    ropePosition: 0,      // Позиция каната от -100 до +100 (0 = центр)
    started: false,       // Началась ли игра
    finished: false,      // Завершена ли игра
    winner: null,         // Победитель ('player1' или 'player2')
    countdown: 3,         // Обратный отсчёт
    // Выносливость игроков (0-100)
    stamina: { player1: 100, player2: 100 },
    // Активные бусты
    boost: { player1: false, player2: false },
    // Случайное событие
    event: null,          // { type: 'double_force', target: 'player1', timeLeft: 3 }
  };
}

// ====================================
// ПОДКЛЮЧЕНИЕ ИГРОКОВ
// ====================================

io.on('connection', (socket) => {
  console.log(`✅ Игрок подключился: ${socket.id}`);

  // Игрок нажал "Найти игру"
  socket.on('find_game', () => {
    if (waitingPlayer === null) {
      // Первый игрок — ждёт соперника
      waitingPlayer = socket;
      socket.emit('waiting', { message: 'Ждём второго игрока...' });
      console.log(`⏳ Игрок ${socket.id} ожидает соперника`);
    } else {
      // Второй игрок нашёлся — создаём комнату
      const roomId = `room_${Date.now()}`;
      const player1 = waitingPlayer;
      const player2 = socket;
      waitingPlayer = null;

      // Добавляем обоих в комнату Socket.io
      player1.join(roomId);
      player2.join(roomId);

      // Сохраняем данные комнаты
      rooms[roomId] = {
        players: [player1.id, player2.id],
        sockets: { player1: player1, player2: player2 },
        gameState: createGameState(),
        countdownTimer: null,
        eventTimer: null,
        eventInterval: null,
      };

      // Запоминаем roomId у каждого сокета
      player1.roomId = roomId;
      player2.roomId = roomId;
      player1.playerNum = 'player1';
      player2.playerNum = 'player2';

      console.log(`🎮 Комната создана: ${roomId}`);

      // Сообщаем игрокам их роли
      player1.emit('game_found', { playerNum: 'player1', roomId });
      player2.emit('game_found', { playerNum: 'player2', roomId });

      // Запускаем обратный отсчёт
      startCountdown(roomId);
    }
  });

  // Игрок нажал кнопку "Тянуть"
  socket.on('pull', () => {
    const room = rooms[socket.roomId];
    if (!room || !room.gameState.started || room.gameState.finished) return;

    const gs = room.gameState;
    const pNum = socket.playerNum; // 'player1' или 'player2'

    // Проверяем выносливость
    if (gs.stamina[pNum] <= 0) return; // Сил нет!

    // Рассчитываем силу нажатия
    let force = 1.5;

    // Учитываем выносливость (чем меньше — тем слабее)
    const staminaFactor = gs.stamina[pNum] / 100;
    force *= staminaFactor;

    // Учитываем буст (x2 сила)
    if (gs.boost[pNum]) force *= 2;

    // Учитываем случайное событие "двойная сила"
    if (gs.event && gs.event.target === pNum && gs.event.type === 'double_force') {
      force *= 2;
    }

    // Двигаем канат в нужную сторону
    if (pNum === 'player1') {
      gs.ropePosition -= force; // Player1 тянет влево
    } else {
      gs.ropePosition += force; // Player2 тянет вправо
    }

    // Уменьшаем выносливость
    gs.stamina[pNum] = Math.max(0, gs.stamina[pNum] - 1.5);

    // Ограничиваем позицию каната
    gs.ropePosition = Math.max(-100, Math.min(100, gs.ropePosition));

    // Проверяем победу (канат дошёл до края)
    if (gs.ropePosition <= -100) {
      endGame(socket.roomId, 'player1');
    } else if (gs.ropePosition >= 100) {
      endGame(socket.roomId, 'player2');
    } else {
      // Отправляем обновлённое состояние всем в комнате
      io.to(socket.roomId).emit('game_update', gs);
    }
  });

  // Игрок активировал буст
  socket.on('boost', () => {
    const room = rooms[socket.roomId];
    if (!room || !room.gameState.started || room.gameState.finished) return;

    const gs = room.gameState;
    const pNum = socket.playerNum;

    // Буст работает только если выносливость > 30
    if (gs.stamina[pNum] < 30 || gs.boost[pNum]) return;

    gs.boost[pNum] = true;
    gs.stamina[pNum] = Math.max(0, gs.stamina[pNum] - 20); // Буст стоит 20 выносливости

    // Буст длится 2 секунды
    setTimeout(() => {
      if (rooms[socket.roomId]) {
        rooms[socket.roomId].gameState.boost[pNum] = false;
        io.to(socket.roomId).emit('game_update', rooms[socket.roomId].gameState);
      }
    }, 2000);

    io.to(socket.roomId).emit('game_update', gs);
  });

  // Игрок хочет сыграть снова
  socket.on('restart', () => {
    const room = rooms[socket.roomId];
    if (!room) return;

    // Сбрасываем состояние игры
    clearTimers(socket.roomId);
    room.gameState = createGameState();
    startCountdown(socket.roomId);
  });

  // Игрок отключился
  socket.on('disconnect', () => {
    console.log(`❌ Игрок отключился: ${socket.id}`);

    // Если игрок был в очереди — убираем
    if (waitingPlayer && waitingPlayer.id === socket.id) {
      waitingPlayer = null;
    }

    // Если игрок был в комнате — уведомляем соперника
    if (socket.roomId && rooms[socket.roomId]) {
      clearTimers(socket.roomId);
      io.to(socket.roomId).emit('opponent_disconnected');
      delete rooms[socket.roomId];
    }
  });
});

// ====================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// ====================================

// Запуск обратного отсчёта перед игрой
function startCountdown(roomId) {
  const room = rooms[roomId];
  if (!room) return;

  room.gameState.countdown = 3;
  io.to(roomId).emit('countdown', { count: 3 });

  room.countdownTimer = setInterval(() => {
    room.gameState.countdown--;

    if (room.gameState.countdown <= 0) {
      clearInterval(room.countdownTimer);
      room.gameState.started = true;
      io.to(roomId).emit('game_start', room.gameState);
      // Запускаем регенерацию выносливости
      startStaminaRegen(roomId);
      // Запускаем случайные события
      scheduleRandomEvent(roomId);
    } else {
      io.to(roomId).emit('countdown', { count: room.gameState.countdown });
    }
  }, 1000);
}

// Регенерация выносливости со временем
function startStaminaRegen(roomId) {
  const room = rooms[roomId];
  if (!room) return;

  room.staminaInterval = setInterval(() => {
    if (!rooms[roomId] || rooms[roomId].gameState.finished) {
      clearInterval(room.staminaInterval);
      return;
    }
    const gs = rooms[roomId].gameState;
    gs.stamina.player1 = Math.min(100, gs.stamina.player1 + 2);
    gs.stamina.player2 = Math.min(100, gs.stamina.player2 + 2);
    io.to(roomId).emit('game_update', gs);
  }, 200);
}

// Случайное событие каждые 8-15 секунд
function scheduleRandomEvent(roomId) {
  const delay = 8000 + Math.random() * 7000; // 8-15 секунд
  rooms[roomId].eventTimer = setTimeout(() => {
    if (!rooms[roomId] || rooms[roomId].gameState.finished) return;

    // Выбираем случайного игрока и тип события
    const target = Math.random() < 0.5 ? 'player1' : 'player2';
    const eventType = 'double_force';

    rooms[roomId].gameState.event = {
      type: eventType,
      target: target,
      timeLeft: 3
    };

    io.to(roomId).emit('random_event', rooms[roomId].gameState.event);
    io.to(roomId).emit('game_update', rooms[roomId].gameState);

    // Событие длится 3 секунды
    setTimeout(() => {
      if (rooms[roomId]) {
        rooms[roomId].gameState.event = null;
        io.to(roomId).emit('event_end');
        io.to(roomId).emit('game_update', rooms[roomId].gameState);
        // Планируем следующее событие
        scheduleRandomEvent(roomId);
      }
    }, 3000);
  }, delay);
}

// Завершение игры
function endGame(roomId, winner) {
  const room = rooms[roomId];
  if (!room) return;

  room.gameState.finished = true;
  room.gameState.winner = winner;
  clearTimers(roomId);

  io.to(roomId).emit('game_over', { winner });
  console.log(`🏆 Игра завершена в комнате ${roomId}. Победитель: ${winner}`);
}

// Очистка таймеров комнаты
function clearTimers(roomId) {
  const room = rooms[roomId];
  if (!room) return;
  clearInterval(room.countdownTimer);
  clearInterval(room.staminaInterval);
  clearTimeout(room.eventTimer);
}

// ====================================
// ЗАПУСК СЕРВЕРА
// ====================================
const PORT = 3000;
server.listen(PORT, () => {
  console.log(`
🎮 =============================================
   АРКАН ТАРТЫШ - Сервер запущен!
   Открой в браузере: http://localhost:${PORT}
   Открой на двух вкладках для игры!
🎮 =============================================
  `);
});
