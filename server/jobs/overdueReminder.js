const cron = require("node-cron");
const Borrowings = require("../models/Borrowings");
const { notifyOverdue } = require("../services/notificationService");

let isJobRunning = false;

const sendOverdueReminders = async () => {
  if (isJobRunning) {
    return;
  }

  isJobRunning = true;

  try {
    const now = new Date();

    const overdueBorrowings = await Borrowings.find({
      status: "Borrowed",
      dueAt: { $lt: now },
      overdueReminderSentAt: { $exists: false },
    })
      .populate("user")
      .populate("equipment");

    for (const borrowing of overdueBorrowings) {
      try {
        if (!borrowing.user || !borrowing.equipment) {
          console.error(
            `Missing user or equipment for borrowing ${borrowing._id}`,
          );
          continue;
        }

        await notifyOverdue(borrowing.user, borrowing, borrowing.equipment);

        borrowing.overdueReminderSentAt = new Date();
        await borrowing.save();
      } catch (emailError) {
        console.error(
          `Overdue reminder failed for borrowing ${borrowing._id}:`,
          emailError,
        );
      }
    }
  } catch (err) {
    console.error("Overdue reminder job failed:", err);
  } finally {
    isJobRunning = false;
  }
};

cron.schedule("0 9 * * *", sendOverdueReminders, {
  timezone: "Asia/Kolkata",
});

module.exports = sendOverdueReminders;
