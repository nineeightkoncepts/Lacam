/** Maps reservation-engine error codes to guest-safe messages. */
export const RESERVATION_ERRORS: Record<string, string> = {
  ROOM_UNAVAILABLE:
    "This room was just booked by another guest. Please select another room or different dates.",
  ROOM_BLOCKED: "This room is unavailable for the selected dates. Please choose another room.",
  ROOM_INACTIVE: "This room is not currently bookable.",
  ROOM_NOT_FOUND: "We could not find the selected room.",
  ROOM_HAS_BOOKINGS: "This room already has reservations in that period and cannot be blocked.",
  BLOCK_OVERLAPS_EXISTING: "There is already a block covering part of that period.",
  INVALID_DATES: "Please choose a check-out date after your check-in date.",
  PAST_DATES: "Check-in cannot be in the past.",
  INVALID_GUESTS: "Please enter a valid number of guests.",
  CAPACITY_EXCEEDED: "The selected rooms cannot accommodate that many guests.",
  NO_ROOMS_SELECTED: "Please select at least one room.",
  INVALID_GUEST: "Please provide the guest's first and last name.",
  BOOKING_NOT_FOUND: "We could not find that reservation.",
  BOOKING_NOT_EDITABLE: "This reservation can no longer be changed.",
  INVALID_STATUS_TRANSITION: "That status change is not allowed from the current status.",
  INVALID_AMOUNT: "Please enter a valid payment amount.",
  NOT_AUTHENTICATED: "Please sign in to continue.",
  FORBIDDEN: "You do not have permission to perform this action.",
};

export function toFriendlyError(message: string | undefined | null): string {
  if (!message) return "Something went wrong. Please try again.";
  for (const code of Object.keys(RESERVATION_ERRORS)) {
    if (message.includes(code)) return RESERVATION_ERRORS[code]!;
  }
  return "Something went wrong. Please try again.";
}

export function errorCode(message: string | undefined | null): string | null {
  if (!message) return null;
  for (const code of Object.keys(RESERVATION_ERRORS)) {
    if (message.includes(code)) return code;
  }
  return null;
}
