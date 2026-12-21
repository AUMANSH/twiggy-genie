export async function request(path, body, method) {
  const response = await fetch("/api/" + path, {
    method: method || (body ? "POST" : "GET"),
    body: body ? JSON.stringify(body) : undefined,
    headers: { "Content-Type": "application/json" },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Object.assign(new Error(data.message || "Please try again."), {
      status: response.status,
    });
  }
  return response.json();
}
export async function streamChat(message, onEvent) {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });
  if (!response.ok) throw new Error((await response.json()).message);
  let buffer = "",
    done = false;
  for await (const chunk of response.body.pipeThrough(
    new TextDecoderStream(),
  )) {
    buffer += chunk;
    const events = buffer.split("\n\n");
    buffer = events.pop();
    for (const line of events) {
      if (!line.startsWith("data: ")) continue;
      const event = JSON.parse(line.slice(6));
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "done") done = true;
      onEvent(event);
    }
  }
  if (!done)
    throw new Error(
      "Connection interrupted. Check your cart and order history.",
    );
}
export const cities = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
];
export const diets = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
};
export const allergyNames = {
  dairy: "Dairy",
  egg: "Egg",
  gluten: "Gluten",
  peanut: "Peanut",
  tree_nut: "Tree nuts",
  soy: "Soy",
  shellfish: "Shellfish",
  fish: "Fish",
};
export const statuses = {
  PLACED: "Order placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};
export const rupees = (n) => "₹" + n.toLocaleString("en-IN");
export const active = (o) =>
  o && !["DELIVERED", "CANCELLED"].includes(o.status);
