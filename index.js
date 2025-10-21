const TelegramBot = require("node-telegram-bot-api");
const axios = require("axios");
const cron = require("node-cron");
const dayjs = require("dayjs");
const utc = require("dayjs/plugin/utc");
const timezone = require("dayjs/plugin/timezone");
require('dotenv').config();

// Kích hoạt plugin múi giờ
dayjs.extend(utc);
dayjs.extend(timezone);

// =============================
// 1️⃣ Cấu hình ban đầu
// =============================
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY;
const TIMEZONE = process.env.TIMEZONE || "Asia/Ho_Chi_Minh"; // Mặc định múi giờ Việt Nam
const HOLIDAY_CALENDAR_ID = "vi.vietnamese#holiday@group.v.calendar.google.com";

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// Bộ nhớ cache cho ngày lễ
let holidayCache = [];
let lastCacheUpdate = null;

// =============================
// 2️⃣ Danh sách ngày đặc biệt
// =============================
const meetDate = "2025-01-05"; // Ngày gặp nhau lần đầu
const loveDate = "2025-01-25"; // Ngày yêu nhau
const birthday = "07-09"; // Chuẩn hóa: MM-DD
const customEvents = [
  { name: "Ngày gặp nhau lần đầu", date: meetDate, repeat: "yearly" },
  { name: "Ngày yêu nhau", date: loveDate, repeat: "yearly" },
  { name: "Sinh nhật cô ấy", date: birthday, repeat: "yearly" },
];

// =============================
// 3️⃣ Hàm lấy ngày lễ từ Google Calendar
// =============================
async function getHolidays() {
  try {
    // Kiểm tra cache (cập nhật mỗi 24 giờ)
    if (lastCacheUpdate && dayjs().diff(lastCacheUpdate, "hour") < 24) {
      console.log("Sử dụng cache ngày lễ:", holidayCache.length, "sự kiện");
      return holidayCache;
    }

    const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
      HOLIDAY_CALENDAR_ID
    )}/events?key=${GOOGLE_API_KEY}&timeMin=${dayjs()
      .startOf("year")
      .toISOString()}&timeMax=${dayjs().endOf("year").add(1, "year").toISOString()}`;

    const res = await axios.get(url);
    holidayCache = (res.data.items || []).map((item) => ({
      name: item.summary,
      date: item.start.date,
    }));
    lastCacheUpdate = dayjs();
    console.log("Đã cập nhật cache ngày lễ:", holidayCache.length, "sự kiện");
    return holidayCache;
  } catch (error) {
    console.error("Lỗi khi lấy ngày lễ:", error.message);
    return [];
  }
}

// =============================
// 4️⃣ Hàm tính các mốc kỷ niệm (100 ngày, 200 ngày, ...)
// =============================
function getMilestoneDates(startDate) {
  const milestones = [];
  const start = dayjs(startDate).tz(TIMEZONE);
  for (let i = 100; i <= 1000; i += 100) { // Mốc 100, 200, ..., 1000 ngày
    const milestoneDate = start.add(i, "day");
    if (milestoneDate.isAfter(dayjs().tz(TIMEZONE))) {
      milestones.push({
        name: `Kỷ niệm ${i} ngày yêu nhau`,
        date: milestoneDate.format("YYYY-MM-DD"),
      });
    }
  }
  console.log("Mốc kỷ niệm:", milestones.length, "sự kiện");
  return milestones;
}

// =============================
// 5️⃣ Hàm kiểm tra ngày sắp đến
// =============================
function isWithinAWeek(dateStr) {
  const today = dayjs().tz(TIMEZONE);
  const target = dayjs(dateStr).tz(TIMEZONE);
  const diff = target.diff(today, "day");
  return diff >= 0 && diff <= 7;
}

// =============================
// 6️⃣ Hàm lấy 10 sự kiện sắp đến
// =============================
async function getUpcomingEvents(limit = 10) {
  const events = [];
  const today = dayjs().tz(TIMEZONE);
  const currentYear = today.year();
  const nextYear = currentYear + 1;

  // Ngày đặc biệt
  for (const ev of customEvents) {
    let eventDateThisYear, eventDateNextYear;
    if (ev.repeat === "yearly") {
      // Chuẩn hóa định dạng ngày: MM-DD hoặc YYYY-MM-DD
      const dateParts = ev.date.includes("-") ? ev.date.split("-") : [];
      if (dateParts.length === 2) {
        // Định dạng MM-DD
        eventDateThisYear = `${currentYear}-${ev.date}`;
        eventDateNextYear = `${nextYear}-${ev.date}`;
      } else {
        // Định dạng YYYY-MM-DD
        eventDateThisYear = ev.date;
        eventDateNextYear = dayjs(ev.date).tz(TIMEZONE).year(nextYear).format("YYYY-MM-DD");
      }
    } else {
      eventDateThisYear = ev.date;
      eventDateNextYear = null;
    }

    if (dayjs(eventDateThisYear).tz(TIMEZONE).isAfter(today)) {
      events.push({
        name: ev.name,
        date: eventDateThisYear,
        emoji: "💖",
      });
    }
    if (eventDateNextYear && dayjs(eventDateNextYear).tz(TIMEZONE).isAfter(today)) {
      events.push({
        name: ev.name,
        date: eventDateNextYear,
        emoji: "💖",
      });
    }
  }

  // Mốc kỷ niệm ngày yêu nhau
  const milestoneDates = getMilestoneDates(loveDate);
  for (const milestone of milestoneDates) {
    if (dayjs(milestone.date).tz(TIMEZONE).isAfter(today)) {
      events.push({
        name: milestone.name,
        date: milestone.date,
        emoji: "💖",
      });
    }
  }

  // Ngày lễ
  const holidays = await getHolidays();
  holidays.forEach((ev) => {
    if (dayjs(ev.date).tz(TIMEZONE).isAfter(today)) {
      events.push({
        name: ev.name,
        date: ev.date,
        emoji: "🎉",
      });
    }
  });

  // Sắp xếp theo ngày và giới hạn số lượng
  const sortedEvents = events
    .sort((a, b) => dayjs(a.date).tz(TIMEZONE).diff(dayjs(b.date).tz(TIMEZONE)))
    .slice(0, limit);
  console.log("Sự kiện sắp đến:", sortedEvents);
  return sortedEvents;
}

// =============================
// 7️⃣ Gửi nhắc nhở
// =============================
async function sendReminders(chatId) {
  try {
    let messages = [];

    // Ngày đặc biệt
    for (const ev of customEvents) {
      const currentYear = dayjs().tz(TIMEZONE).year();
      const nextYear = currentYear + 1;
      let eventDateThisYear, eventDateNextYear;
      if (ev.repeat === "yearly") {
        const dateParts = ev.date.includes("-") ? ev.date.split("-") : [];
        if (dateParts.length === 2) {
          eventDateThisYear = `${currentYear}-${ev.date}`;
          eventDateNextYear = `${nextYear}-${ev.date}`;
        } else {
          eventDateThisYear = ev.date;
          eventDateNextYear = dayjs(ev.date).tz(TIMEZONE).year(nextYear).format("YYYY-MM-DD");
        }
      } else {
        eventDateThisYear = ev.date;
        eventDateNextYear = null;
      }

      if (isWithinAWeek(eventDateThisYear)) {
        messages.push(`💖 Sắp tới ${ev.name} (${dayjs(eventDateThisYear).tz(TIMEZONE).format("DD/MM/YYYY")})`);
      } else if (eventDateNextYear && isWithinAWeek(eventDateNextYear)) {
        messages.push(`💖 Sắp tới ${ev.name} (${dayjs(eventDateNextYear).tz(TIMEZONE).format("DD/MM/YYYY")})`);
      }
    }

    // Mốc kỷ niệm ngày yêu nhau
    const milestoneDates = getMilestoneDates(loveDate);
    for (const milestone of milestoneDates) {
      if (isWithinAWeek(milestone.date)) {
        messages.push(`💖 ${milestone.name} (${dayjs(milestone.date).tz(TIMEZONE).format("DD/MM/YYYY")})`);
      }
    }

    // Ngày lễ
    const holidays = await getHolidays();
    for (const ev of holidays) {
      if (isWithinAWeek(ev.date)) {
        messages.push(`🎉 Sắp tới ${ev.name} (${dayjs(ev.date).tz(TIMEZONE).format("DD/MM/YYYY")})`);
      }
    }

    if (messages.length > 0) {
      const text = messages.join("\n");
      await bot.sendMessage(chatId, `📅 Lịch nhắc trong 7 ngày tới:\n${text}`);
    } else {
      console.log("Không có sự kiện nào trong 7 ngày tới.");
    }
  } catch (error) {
    console.error("Lỗi khi gửi nhắc nhở:", error.message);
  }
}

// =============================
// 8️⃣ Cron job chạy mỗi sáng 8h
// =============================
cron.schedule("0 8 * * *", () => {
  console.log("Chạy cron job nhắc nhở...");
  sendReminders(process.env.CHAT_ID); // Sử dụng CHAT_ID mặc định từ .env
}, {
  timezone: TIMEZONE
});

// =============================
// 9️⃣ Xử lý lệnh /start
// =============================
bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  try {
    await bot.sendMessage(chatId, "Xin chào 💕! Bot sẽ nhắc bạn các ngày kỷ niệm & lễ trong 7 ngày tới! Dùng /list để xem 10 sự kiện sắp đến.");
    console.log("CHAT_ID:", chatId);
  } catch (error) {
    console.error("Lỗi khi xử lý /start:", error.message);
  }
});

// =============================
// 10️⃣ Xử lý lệnh /list
// =============================
bot.onText(/\/list/, async (msg) => {
  const chatId = msg.chat.id;
  try {
    // Lấy 10 sự kiện sắp đến
    const upcomingEvents = await getUpcomingEvents(10);

    if (upcomingEvents.length > 0) {
      const messages = upcomingEvents.map(
        (ev) => `${ev.emoji} ${ev.name}: ${dayjs(ev.date).tz(TIMEZONE).format("DD/MM/YYYY")}`
      );
      const text = `📅 **10 sự kiện kỷ niệm sắp đến:**\n\n${messages.join("\n")}`;
      await bot.sendMessage(chatId, text, { parse_mode: "Markdown" });
    } else {
      await bot.sendMessage(chatId, "📅 Không có sự kiện nào sắp đến!", { parse_mode: "Markdown" });
    }
  } catch (error) {
    console.error("Lỗi khi xử lý /list:", error.message);
    await bot.sendMessage(chatId, "Đã có lỗi xảy ra khi lấy danh sách. Vui lòng thử lại sau!", { parse_mode: "Markdown" });
  }
});