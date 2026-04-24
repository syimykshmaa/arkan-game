// =============================================
// АРКАН ТАРТЫШ — Клиент (script.js)
// =============================================

// Подключаемся к серверу через Socket.io
const socket = io();

// ===== ПЕРЕМЕННЫЕ СОСТОЯНИЯ =====
let myPlayerNum = null;   // 'player1' или 'player2'
let gameState   = null;   // Текущее состояние игры
let boostActive = false;  // Активен ли мой буст

// ===== ССЫЛКИ НА ЭЛЕМЕНТЫ DOM =====
const screens = {
  menu:       document.getElementById('screen-menu'),
  waiting:    document.getElementById('screen-waiting'),
  countdown:  document.getElementById('screen-countdown'),
  game:       document.getElementById('screen-game'),
  gameover:   document.getElementById('screen-gameover'),
  disconnect: document.getElementById('screen-disconnect'),
};

const elCountdownNum = document.getElementById('countdown-num');
const elRopeMarker   = document.getElementById('rope-marker');
const elStaminaP1    = document.getElementById('stamina-p1');
const elStaminaP2    = document.getElementById('stamina-p2');
const elStatusText   = document.getElementById('status-text');
const elEventBanner  = document.getElementById('event-banner');
const elEventText    = document.getElementById('event-text');
const elWinnerText   = document.getElementById('winner-text');
const elWinnerSub    = document.getElementById('winner-sub');
const elBtnBoost     = document.getElementById('btn-boost');
const elYouP1        = document.getElementById('you-p1');
const elYouP2        = document.getElementById('you-p2');
const elWinLeft      = document.querySelector('.win-zone.left');
const elWinRight     = document.querySelector('.win-zone.right');

// ===== ПЕРЕКЛЮЧЕНИЕ ЭКРАНОВ =====
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

// ===== КНОПКА "НАЙТИ ИГРУ" =====
function findGame() {
  showScreen('waiting');
  socket.emit('find_game'); // Отправляем серверу запрос
}

// ===== ДЕЙСТВИЕ: ТЯНУТЬ КАНАТ =====
function doPull() {
  if (!gameState || !gameState.started || gameState.finished) return;
  socket.emit('pull'); // Отправляем серверу

  // Визуальный эффект нажатия кнопки
  const btn = document.getElementById('btn-pull');
  btn.classList.add('boosted');
  setTimeout(() => btn.classList.remove('boosted'), 100);
}

// ===== ДЕЙСТВИЕ: БУСТ =====
function doBoost() {
  if (!gameState || !gameState.started || gameState.finished) return;
  socket.emit('boost');
}

// ===== ПЕРЕЗАПУСК ИГРЫ =====
function restartGame() {
  socket.emit('restart');
}

// ===== КЛАВИАТУРА =====
document.addEventListener('keydown', (e) => {
  // Пробел — тянуть
  if (e.code === 'Space') {
    e.preventDefault(); // Чтобы страница не прокручивалась
    doPull();
  }
  // B — буст
  if (e.code === 'KeyB') {
    doBoost();
  }
});

// ===== ОБНОВЛЕНИЕ ИГРОВОГО ИНТЕРФЕЙСА =====
function updateUI(gs) {
  if (!gs) return;
  gameState = gs;

  // --- Позиция маркера каната ---
  // ropePosition от -100 до +100, переводим в проценты (0% = левый край, 100% = правый)
  const percent = (gs.ropePosition + 100) / 200 * 100;
  elRopeMarker.style.left = percent + '%';

  // --- Подсветка зон победы ---
  elWinLeft.classList.toggle('glow', gs.ropePosition < -60);
  elWinRight.classList.toggle('glow', gs.ropePosition > 60);

  // --- Полосы выносливости ---
  const s1 = gs.stamina.player1;
  const s2 = gs.stamina.player2;

  elStaminaP1.style.width = s1 + '%';
  elStaminaP2.style.width = s2 + '%';

  // Мигаем если мало сил
  elStaminaP1.classList.toggle('low', s1 < 25);
  elStaminaP2.classList.toggle('low', s2 < 25);

  // Цвет выносливости по уровню
  if (s1 < 30)      elStaminaP1.style.background = 'linear-gradient(90deg, #6b0000, #c1121f)';
  else if (s1 < 60) elStaminaP1.style.background = 'linear-gradient(90deg, #7b3f00, #e76f51)';
  else              elStaminaP1.style.background = '';

  if (s2 < 30)      elStaminaP2.style.background = 'linear-gradient(90deg, #023e8a, #0077b6)';
  else if (s2 < 60) elStaminaP2.style.background = 'linear-gradient(90deg, #023e8a, #4895ef)';
  else              elStaminaP2.style.background = '';

  // --- Статус кто побеждает ---
  let statusMsg = 'Тяни!';
  if (gs.ropePosition < -20)      statusMsg = '🔴 Игрок 1 побеждает!';
  else if (gs.ropePosition > 20)  statusMsg = '🔵 Игрок 2 побеждает!';
  else statusMsg = '⚔️ Равный бой!';
  elStatusText.textContent = statusMsg;

  // --- Состояние кнопки буста ---
  const myStamina = myPlayerNum === 'player1' ? s1 : s2;
  const myBoost   = myPlayerNum === 'player1' ? gs.boost.player1 : gs.boost.player2;
  elBtnBoost.disabled = myBoost || myStamina < 30;
}

// =============================================
// СОБЫТИЯ SOCKET.IO (получаем с сервера)
// =============================================

// Ожидание соперника
socket.on('waiting', () => {
  showScreen('waiting');
});

// Игра найдена — нам назначили роль
socket.on('game_found', (data) => {
  myPlayerNum = data.playerNum;

  // Помечаем "ТЫ" у нужного игрока
  if (myPlayerNum === 'player1') {
    elYouP1.textContent = 'ТЫ';
    elYouP2.textContent = '';
  } else {
    elYouP2.textContent = 'ТЫ';
    elYouP1.textContent = '';
  }

  console.log(`Ты: ${myPlayerNum}`);
});

// Обратный отсчёт
socket.on('countdown', (data) => {
  showScreen('countdown');
  elCountdownNum.textContent = data.count;
  // Перезапускаем анимацию
  elCountdownNum.style.animation = 'none';
  requestAnimationFrame(() => {
    elCountdownNum.style.animation = 'pop 0.4s ease';
  });
});

// Игра началась!
socket.on('game_start', (gs) => {
  gameState = gs;
  showScreen('game');
  elEventBanner.classList.add('hidden');
  elBtnBoost.disabled = false;

  // Сбрасываем позицию маркера
  elRopeMarker.style.left = '50%';
  updateUI(gs);
});

// Обновление состояния игры (реалтайм)
socket.on('game_update', (gs) => {
  updateUI(gs);
});

// Случайное событие началось
socket.on('random_event', (event) => {
  const isMe = event.target === myPlayerNum;
  const targetName = event.target === 'player1' ? '🔴 Игрок 1' : '🔵 Игрок 2';

  elEventBanner.classList.remove('hidden');
  elEventText.textContent = `⚡ ДВОЙНАЯ СИЛА для ${targetName}! (3 сек)`;

  // Если событие для меня — яркая анимация
  if (isMe) {
    elEventBanner.style.background = 'linear-gradient(90deg, #ff9a00, #ffcc00)';
  } else {
    elEventBanner.style.background = 'linear-gradient(90deg, var(--gold-dark), var(--gold))';
  }
});

// Событие завершилось
socket.on('event_end', () => {
  elEventBanner.classList.add('hidden');
});

// Игра закончена — победитель
socket.on('game_over', (data) => {
  const iAmWinner = data.winner === myPlayerNum;

  if (iAmWinner) {
    document.getElementById('trophy-icon').textContent = '🏆';
    elWinnerText.textContent = '🎉 Ты победил!';
    elWinnerSub.textContent = 'Отличная работа!';
  } else {
    document.getElementById('trophy-icon').textContent = '😔';
    elWinnerText.textContent = 'Ты проиграл';
    elWinnerSub.textContent = 'Попробуй ещё раз!';
  }

  showScreen('gameover');
});

// Соперник отключился
socket.on('opponent_disconnected', () => {
  showScreen('disconnect');
});
