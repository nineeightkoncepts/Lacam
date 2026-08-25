import { jsPDF } from "jspdf";

import { formatDate } from "./dates";

export type PdfRoom = {
  name: string;
  roomNumber: string;
  bedConfiguration?: string | null | undefined;
  capacity: number;
  pricePerNight: number;
  totalPrice: number;
  currency: string;
  imageUrl?: string | null | undefined;
};

export type BookingPdfData = {
  reference: string;
  status: string;
  guestName: string;
  email?: string | undefined;
  phone?: string | undefined;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  mealPlan: string;
  total: number;
  currency: string;
  specialRequests?: string | undefined;
  rooms: PdfRoom[];
};

async function loadImage(url: string): Promise<{ data: string; w: number; h: number } | null> {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    if (!loaded) return null;
    const canvas = document.createElement("canvas");
    const maxW = 640;
    const scale = Math.min(1, maxW / loaded.naturalWidth);
    canvas.width = Math.round(loaded.naturalWidth * scale);
    canvas.height = Math.round(loaded.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(loaded, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL("image/jpeg", 0.82), w: canvas.width, h: canvas.height };
  } catch {
    return null;
  }
}

export async function generateBookingPdf(data: BookingPdfData) {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const m = 48;
  let y = m;

  // Header band
  doc.setFillColor(29, 61, 46);
  doc.rect(0, 0, pageW, 96, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.text("Lacam Lodge", m, 46);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text("Sipi Falls, Uganda · Reservation confirmation", m, 68);
  doc.setFontSize(10);
  doc.text(data.status.toUpperCase(), pageW - m, 46, { align: "right" });

  y = 130;
  doc.setTextColor(25, 25, 25);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("RESERVATION REFERENCE", m, y);
  doc.setFontSize(20);
  doc.text(data.reference, m, y + 24);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(data.guestName, pageW - m, y, { align: "right" });
  if (data.email) doc.text(data.email, pageW - m, y + 16, { align: "right" });
  if (data.phone) doc.text(data.phone, pageW - m, y + 32, { align: "right" });

  y += 50;
  doc.setDrawColor(220, 216, 208);
  doc.line(m, y, pageW - m, y);
  y += 26;

  // Stay details grid
  const cells: [string, string][] = [
    ["Check-in", `${formatDate(data.checkIn)}  ·  from 14:00`],
    ["Check-out", `${formatDate(data.checkOut)}  ·  by 10:00`],
    ["Nights", `${data.nights} night${data.nights === 1 ? "" : "s"}`],
    ["Guests", `${data.guests}`],
    ["Rate", data.mealPlan],
    ["Total", `${data.currency} ${data.total.toFixed(2)} (incl. taxes)`],
  ];
  const colW = (pageW - m * 2) / 2;
  cells.forEach(([label, value], i) => {
    const cx = m + (i % 2) * colW;
    const cy = y + Math.floor(i / 2) * 44;
    doc.setFontSize(8.5);
    doc.setTextColor(120, 116, 108);
    doc.text(label.toUpperCase(), cx, cy);
    doc.setFontSize(11.5);
    doc.setTextColor(25, 25, 25);
    doc.text(value, cx, cy + 16);
  });
  y += Math.ceil(cells.length / 2) * 44 + 10;

  doc.setDrawColor(220, 216, 208);
  doc.line(m, y, pageW - m, y);
  y += 24;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(25, 25, 25);
  doc.text("Your rooms", m, y);
  y += 14;

  for (const room of data.rooms) {
    const blockH = 96;
    if (y + blockH > pageH - 80) {
      doc.addPage();
      y = m;
    }
    const imgW = 130;
    const imgH = 86;
    let textX = m;
    if (room.imageUrl) {
      const img = await loadImage(room.imageUrl);
      if (img) {
        doc.addImage(img.data, "JPEG", m, y, imgW, imgH, undefined, "FAST");
        textX = m + imgW + 16;
      }
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(room.name, textX, y + 16);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(110, 106, 98);
    const meta = [
      `Room ${room.roomNumber}`,
      room.bedConfiguration || null,
      `Sleeps ${room.capacity}`,
    ]
      .filter(Boolean)
      .join("  ·  ");
    doc.text(meta, textX, y + 34);
    doc.setTextColor(25, 25, 25);
    doc.text(
      `${room.currency} ${room.pricePerNight.toFixed(2)} / night  ·  ${data.nights} night${
        data.nights === 1 ? "" : "s"
      }`,
      textX,
      y + 52,
    );
    doc.setFont("helvetica", "bold");
    doc.text(`${room.currency} ${room.totalPrice.toFixed(2)}`, textX, y + 70);
    y += blockH + 12;
  }

  if (data.specialRequests) {
    if (y + 70 > pageH - 80) {
      doc.addPage();
      y = m;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("Special requests", m, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(90, 86, 80);
    const lines = doc.splitTextToSize(data.specialRequests, pageW - m * 2);
    doc.text(lines, m, y + 16);
    y += 16 + lines.length * 13 + 12;
    doc.setTextColor(25, 25, 25);
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(130, 126, 118);
    doc.text(
      "Please present this confirmation and your reference at check-in. Rates include the Sipi Town Council tax.",
      m,
      pageH - 46,
    );
    doc.text(`lacamlodge.com  ·  Page ${p} of ${pages}`, m, pageH - 32);
  }

  const base64 = doc.output("datauristring").split(",")[1] ?? "";
  return {
    base64,
    download: () => doc.save(`Lacam-Lodge-${data.reference}.pdf`),
  };
}
