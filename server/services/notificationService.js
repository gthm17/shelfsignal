const sendEmail = require("../utils/sendEmail");

const formatDate = (date) => {
  if (!date || Number.isNaN(new Date(date).getTime())) {
    return "Not available";
  }

  return new Date(date).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
  });
};

const sendNotification = async (user, subject, message) => {
  if (!user || typeof user.email !== "string" || !user.email.trim()) {
    throw new Error("Invalid notification recipient.");
  }

  return sendEmail(user.email, subject, message);
};

// 1. Successful borrowing → User
const notifyBorrowingSuccess = async (user, borrowing, equipment) => {
  return sendNotification(
    user,
    "ShelfSignal - Borrowing Confirmation",
    `Hello ${user.name},

Your equipment borrowing has been confirmed.

Equipment: ${equipment.name}
Quantity: ${borrowing.quantity}
Borrowed At: ${formatDate(borrowing.borrowedAt)}
Due At: ${formatDate(borrowing.dueAt)}

Please return the equipment before the due date.

ShelfSignal Team`,
  );
};

// 2. Extension requested → Admin
const notifyExtensionRequested = async (admin, user, borrowing, equipment) => {
  return sendNotification(
    admin,
    "ShelfSignal - New Extension Request",
    `Hello ${admin.name},

A user has requested an extension.

User: ${user.name}
Email: ${user.email}
Equipment: ${equipment.name}
Quantity: ${borrowing.quantity}
Current Due Date: ${formatDate(borrowing.dueAt)}

Please review the extension request in the Admin dashboard.

ShelfSignal Team`,
  );
};

// 3. Extension approved → User
const notifyExtensionApproved = async (user, borrowing, equipment) => {
  const newDueDate = borrowing.extension?.extendedDueAt || borrowing.dueAt;

  return sendNotification(
    user,
    "ShelfSignal - Extension Approved",
    `Hello ${user.name},

Your extension request has been approved.

Equipment: ${equipment.name}
New Due Date: ${formatDate(newDueDate)}

ShelfSignal Team`,
  );
};

// 4. Extension rejected → User
const notifyExtensionRejected = async (user, borrowing, equipment) => {
  return sendNotification(
    user,
    "ShelfSignal - Extension Rejected",
    `Hello ${user.name},

Your extension request has been rejected.

Equipment: ${equipment.name}
Original Due Date: ${formatDate(borrowing.dueAt)}

Please return the equipment by the due date.

ShelfSignal Team`,
  );
};

// 5. Equipment overdue → User
const notifyOverdue = async (user, borrowing, equipment) => {
  return sendNotification(
    user,
    "ShelfSignal - Equipment Overdue",
    `Hello ${user.name},

Your borrowed equipment is overdue.

Equipment: ${equipment.name}
Quantity: ${borrowing.quantity}
Due Date: ${formatDate(borrowing.dueAt)}

Please return the equipment as soon as possible.

ShelfSignal Team`,
  );
};

module.exports = {
  notifyBorrowingSuccess,
  notifyExtensionRequested,
  notifyExtensionApproved,
  notifyExtensionRejected,
  notifyOverdue,
};
