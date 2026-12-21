import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  CloudSun,
  UsersRound,
  History,
  LoaderCircle,
  MapPin,
  Mic,
  Plus,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  Volume2,
  VolumeX,
  Wallet,
  Utensils,
  SquarePen,
  X,
} from "lucide-react";
import { Cart, Art, Dialog, Photo, Tracking } from "./panels";
import { Group } from "./group";
import { active, request, rupees, streamChat } from "./client";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/manrope";
import "./style.css";
import "./group.css";

const initial = {
  profile: {
    city: "Bengaluru",
    address: "City centre",
    budget: 500,
    diet: "veg",
    allergens: [],
  },
  cart: { items: [] },
  orders: [],
};
const suggestions = [
  ["Something spicy", "Find something spicy under ₹300"],
  ["South Indian", "Show me South Indian food"],
  ["Sweet treats", "Suggest a dessert"],
];
const shortCuts = [
  [Wallet, "Under ₹300", "Show me meals under ₹300", "orange"],
  [Clock3, "In 30 minutes", "Find food that arrives in 30 minutes", "green"],
  [Sparkles, "Surprise me", "Surprise me", "purple"],
  [History, "My usual", "Reorder my usual", "blue"],
];
function Welcome({ send, busy }) {
  return (
    <div className="welcome">
      <Art />
      <h1>
        What are you <em>craving?</em>
      </h1>
      <p>
        Tell me your mood, budget, or dietary needs. I’ll find your next meal.
      </p>
      <div className="suggestions">
        {suggestions.map(([name, text], index) => (
          <button
            key={name}
            className="suggestion"
            onClick={() => send(text)}
            disabled={busy}
          >
            <Photo index={index} />
            <span className="shade" />
            <span className="label">
              {name}
              <ArrowUpRight />
            </span>
          </button>
        ))}
      </div>
      <div className="shortcuts">
        {shortCuts.map(([Icon, name, text, color]) => (
          <button key={name} onClick={() => send(text)} disabled={busy}>
            <Icon className={color} size={17} />
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
const toolLabels = {
  view_cart: "Checked cart",
  search_restaurants: "Searched restaurants",
  get_menu: "Read menu",
  add_to_cart: "Updated cart",
  preview_order: "Prepared preview",
  place_order: "Checked confirmation",
  cancel_order: "Cancellation",
  track_order: "Checked delivery",
};
function Trace({ calls, model }) {
  if (!calls.length) return null;
  return (
    <details className="trace">
      <summary>
        <span className="live-dot" />
        {calls.length} tool call{calls.length > 1 ? "s" : ""}
        {model && (
          <span className="model-label">
            {model.ok ? model.model : "Catalogue fallback"}
          </span>
        )}
        <ChevronDown size={14} />
      </summary>
      {model && (
        <div>
          <b>{model.model}</b>{" "}
          {model.ok
            ? "called " + model.name + " · " + model.ms + " ms"
            : "unavailable · used catalogue rules"}
          {model.ok && <code>{JSON.stringify(model.args)}</code>}
        </div>
      )}
      {calls.map(({ name, detail, args, ms, ok }, i) => (
        <div key={i}>
          <div className="between">
            <b>{ok ? toolLabels[name] : "Blocked"}</b>
            <span>
              {detail} · {ms} ms
            </span>
          </div>
          <code>
            {name}(
            {Object.entries(args)
              .filter(([, v]) => !Array.isArray(v) || v.length)
              .map(([k, v]) => k + "=" + v)
              .join(", ")}
            )
          </code>
        </div>
      ))}
    </details>
  );
}
function Conversation({ turns, busy, send, state }) {
  const last = turns.length - 1;
  return (
    <div className="messages" aria-live="polite">
      {turns.map(({ question, calls, text, reply, model, thinking }, i) => {
        const order = state.orders.find(
          (o) => o.order_id === reply?.order?.order_id,
        );
        return (
          <React.Fragment key={i}>
            <div className="question">{question}</div>
            <div className="answer">
              <Art small />
              <div>
                <div className="name">
                  Genie <Sparkles size={14} />
                </div>
                <Trace calls={calls} model={model} />
                {text ? (
                  <p>{text}</p>
                ) : (
                  <span className="thinking">
                    {thinking
                      ? "Matching dishes with " + thinking + "…"
                      : "Thinking…"}
                  </span>
                )}
                {reply?.weather && (
                  <a
                    className="weather-credit"
                    href="https://open-meteo.com/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <CloudSun size={14} />
                    Open-Meteo ·{" "}
                    {new Date(reply.weather.observed_at).toLocaleTimeString(
                      "en-IN",
                      {
                        timeZone: "Asia/Kolkata",
                        hour: "2-digit",
                        minute: "2-digit",
                      },
                    )}{" "}
                    IST <ArrowUpRight size={12} />
                  </a>
                )}
                {reply?.offers?.map((d) => (
                  <button
                    key={d.id}
                    className="offer"
                    disabled={i !== last || busy}
                    onClick={() => send("Choose " + d.id, "Add " + d.name)}
                  >
                    <span>
                      <b>
                        <span className={"dot " + d.veg_type} />
                        {reply.qty > 1 ? reply.qty + " × " : ""}
                        {d.name}
                      </b>
                      <small>
                        {d.restaurant} · {d.eta_minutes} min · Spice{" "}
                        {d.spice_level}/5
                      </small>
                    </span>
                    <b>
                      {rupees(d.price * reply.qty)}
                      <Plus size={17} />
                    </b>
                  </button>
                ))}
                {reply?.cart && (
                  <div className="preview">
                    <h3>{reply.restaurant}</h3>
                    {reply.cart.map((d) => (
                      <div className="between" key={d.id}>
                        <span>
                          {d.quantity} × {d.name}
                        </span>
                        <b>{rupees(d.subtotal)}</b>
                      </div>
                    ))}
                    <div className="between">
                      <b>Total</b>
                      <b>{rupees(reply.total)}</b>
                    </div>
                    {i === last && state.awaiting && !busy && (
                      <div className="actions">
                        <button className="primary" onClick={() => send("Yes")}>
                          {state.extra
                            ? "Yes, confirm total"
                            : "Yes, place order"}
                          <Check size={16} />
                        </button>
                        <button onClick={() => send("No")}>Not now</button>
                      </div>
                    )}
                  </div>
                )}
                {order && (
                  <Tracking order={order} disabled={busy} send={send} />
                )}
              </div>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}
function App() {
  const [link, setLink] = useState(() =>
    location.hash.startsWith("#group=") ? location.hash.slice(7) : "",
  );
  const [state, setState] = useState(initial),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState([]),
    [input, setInput] = useState(""),
    [panel, setPanel] = useState(""),
    [mobile, setMobile] = useState(false);
  const [sound, setSound] = useState(false),
    [listening, setListening] = useState(false),
    [notice, setNotice] = useState("");
  const scroll = useRef(),
    composer = useRef(),
    speech = useRef(),
    queued = useRef();
  const latest = state.orders[0];
  function report(e) {
    setNotice(e.message || String(e));
  }
  useEffect(() => {
    request("me")
      .catch((e) => {
        if (e.status === 401) return request("guest", {});
        throw e;
      })
      .then((data) => {
        setState(data);
        setReady(true);
        if (link) setPanel("group");
        if (data.cart.items.length)
          setNotice("Your cart is saved. Review it for a fresh confirmation.");
      })
      .catch(report);
  }, []);
  const watching = state.orders
    .filter(active)
    .map((o) => o.order_id)
    .join(",");
  useEffect(() => {
    if (!ready || busy || (!state.email && !state.group)) return;
    let stopped = false;
    const sync = () =>
      request("me")
        .then((data) => {
          if (!stopped) setState(data);
        })
        .catch(report);
    window.addEventListener("focus", sync);
    const timer = state.group
      ? setInterval(() => {
          if (!document.hidden) sync();
        }, 6500)
      : null;
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", sync);
    };
  }, [ready, busy, state.email, state.group?.invite]);
  useEffect(() => {
    function onInvite() {
      if (location.hash.startsWith("#group=")) {
        setLink(location.hash.slice(7));
        setPanel("group");
      }
    }
    window.addEventListener("hashchange", onInvite);
    return () => window.removeEventListener("hashchange", onInvite);
  }, []);
  function closeGroup() {
    if (link)
      history.replaceState(null, "", location.pathname + location.search);
    setLink("");
    setPanel("");
    request("me").then(setState).catch(report);
  }
  useEffect(() => {
    if (!watching) return;
    const sources = watching
      .split(",")
      .slice(0, 4)
      .map((id) => {
        const events = new EventSource("/api/orders/" + id + "/events");
        events.onmessage = (e) => {
          const { order } = JSON.parse(e.data);
          setState((prev) => ({
            ...prev,
            orders: prev.orders.map((old) =>
              old.order_id === id && active(old) ? order : old,
            ),
          }));
          if (!active(order)) events.close();
        };
        return events;
      });
    return () => sources.forEach((source) => source.close());
  }, [watching]);
  useEffect(() => {
    if (ready && queued.current) {
      const next = queued.current;
      queued.current = null;
      send(...next);
    }
  }, [ready]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [turns, busy]);
  useEffect(() => {
    function esc(e) {
      if (e.key === "Escape") setMobile(false);
    }
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  async function send(message, label, hide = true) {
    if (!message.trim() || busy) return;
    if (!ready) {
      queued.current = [message, label, hide];
      setNotice("Connecting to Genie…");
      return;
    }
    setPanel("");
    if (hide) setMobile(false);
    setNotice("");
    setInput("");
    setBusy(true);
    speech.current?.stop();
    window.speechSynthesis?.cancel();
    const turn = { question: label || message, calls: [], text: "" };
    function update() {
      setTurns([...turns, { ...turn, calls: [...turn.calls] }]);
    }
    update();
    try {
      await streamChat(message, (event) => {
        if (event.type === "tool") turn.calls.push(event);
        if (event.type === "thinking") turn.thinking = event.model;
        if (event.type === "model") {
          turn.model = event;
          turn.thinking = null;
        }
        if (event.type === "text") turn.text += event.text;
        if (event.type === "done") {
          setState(event.state);
          turn.reply = event.reply;
          turn.text = event.reply.text;
          if (sound && window.speechSynthesis) {
            const utterance = new SpeechSynthesisUtterance(
              turn.text.replaceAll("₹", " rupees "),
            );
            utterance.lang = "en-IN";
            window.speechSynthesis.speak(utterance);
          }
        }
        update();
      });
    } catch (e) {
      turn.thinking = null;
      turn.text =
        e instanceof TypeError
          ? "Connection interrupted. Check your cart and order history before trying again."
          : e.message;
      update();
      try {
        setState(await request("me"));
      } catch {
        setNotice("Session expired. Refresh to start again.");
      }
    } finally {
      setBusy(false);
    }
  }
  function listen() {
    if (listening) {
      speech.current.stop();
      return;
    }
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Speech)
      return setNotice(
        "Voice input needs a browser with speech recognition, such as Chrome.",
      );
    const engine = new Speech();
    engine.lang = "en-IN";
    speech.current = engine;
    engine.onresult = (e) => {
      setInput(e.results[0][0].transcript);
      composer.current?.focus();
    };
    engine.onerror = () =>
      setNotice(
        "No voice input received. Check microphone access or type your request.",
      );
    engine.onend = () => {
      setListening(false);
      speech.current = null;
    };
    setListening(true);
    setNotice("");
    engine.start();
  }
  function open(name) {
    if (ready && !busy) {
      setMobile(false);
      setPanel(name);
    }
  }
  function done(data, reset) {
    setState(data);
    setNotice("");
    if (reset) {
      setTurns([]);
      setInput("");
      window.speechSynthesis?.cancel();
    } else setNotice("Preferences saved. I’ll use them for your next request.");
  }
  function newChat() {
    if (state.cart.items.length || turns.length) open("reset");
    else {
      setInput("");
      composer.current.focus();
    }
  }
  return (
    <div className="app">
      <header>
        <div className="brand">
          <img src="/twiggy.svg" alt="" />
          Twiggy<span>Genie</span>
        </div>
        <button className="location" onClick={() => open("location")}>
          <MapPin size={18} />
          <span>{state.profile.city}</span>
          <ChevronDown size={15} />
        </button>
        <div className="grow" />
        <button className="orders" onClick={() => open("orders")}>
          <ReceiptText size={19} />
          <span>Orders</span>
          {active(latest) && <i />}
        </button>
        <span className="separator" />
        <button
          className="account"
          aria-label={state.email ? "Your account" : "Sign in"}
          onClick={() => open(state.email ? "account" : "login")}
        >
          <span className="avatar">
            {state.email ? (
              state.email[0].toUpperCase()
            ) : (
              <UserRound size={18} />
            )}
          </span>
          <span>{state.email ? state.email.split("@")[0] : "Sign in"}</span>
          <ChevronDown size={15} />
        </button>
        <button
          className="mobile icon"
          aria-label="Your cart"
          onClick={() => setMobile(true)}
        >
          <ShoppingBag size={21} />
          {state.cart.items.length > 0 && <i />}
        </button>
      </header>
      <main>
        <div className="chat">
          <div className="toolbar">
            <button className="soft" disabled={busy} onClick={newChat}>
              <SquarePen size={16} />
              New chat
            </button>
            <button
              className="soft group-button"
              onClick={() => open("group")}
              disabled={busy || !ready}
            >
              <UsersRound size={17} />
              {state.group ? "Sharing cart" : "Group order"}
            </button>
            <div className="grow" />
            <button
              className="soft weather-button"
              aria-label="Weather picks"
              title="Suggest food for the weather"
              disabled={busy}
              onClick={() => send("Suggest food for today's weather")}
            >
              <CloudSun size={18} />
              <span>Weather picks</span>
            </button>
            <button
              className="icon sound"
              title={sound ? "Mute voice replies" : "Read replies aloud"}
              aria-label={sound ? "Mute voice replies" : "Read replies aloud"}
              aria-pressed={sound}
              onClick={() => {
                window.speechSynthesis?.cancel();
                setSound(!sound);
              }}
            >
              {sound ? <Volume2 /> : <VolumeX />}
            </button>
            <button
              className="icon mobile"
              aria-label="Preferences"
              onClick={() => open("preferences")}
            >
              <SlidersHorizontal size={19} />
            </button>
          </div>
          <div className="scroll" ref={scroll}>
            {turns.length ? (
              <Conversation {...{ turns, busy, state, send }} />
            ) : (
              <Welcome {...{ send, busy }} />
            )}
          </div>
          <div className="compose-area">
            {notice && (
              <div className="notice" role="status">
                {notice}
                <button
                  aria-label="Dismiss"
                  className="icon"
                  onClick={() => setNotice("")}
                >
                  <X size={15} />
                </button>
              </div>
            )}
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                send(input.trim());
              }}
            >
              <Sparkles className="magic" size={22} />
              <input
                ref={composer}
                aria-label="Message Genie"
                maxLength={800}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  listening
                    ? "Listening…"
                    : window.innerWidth < 600
                      ? "What would you like?"
                      : "Ask Genie for anything you’re craving..."
                }
              />
              <button
                type="button"
                className={"icon mic " + (listening ? "on" : "")}
                onClick={listen}
                aria-label={listening ? "Stop listening" : "Use microphone"}
                disabled={busy}
              >
                <Mic size={21} />
              </button>
              <button
                className="send"
                aria-label="Send message"
                disabled={busy || !input.trim()}
              >
                {busy ? (
                  <LoaderCircle className="spin" />
                ) : (
                  <ArrowUp size={23} strokeWidth={2.25} />
                )}
              </button>
            </form>
            <div className="assurance">
              <ShieldCheck size={14} />
              Genie always asks before placing your order.
            </div>
          </div>
        </div>
        <Cart
          {...{ state, open, send, busy, mobile }}
          close={() => setMobile(false)}
        />
      </main>
      {panel === "group" ? (
        <Group
          {...{ state, setState, link }}
          close={closeGroup}
          preferences={() => setPanel("preferences")}
          review={() => {
            setLink("");
            if (link) history.replaceState(null, "", location.pathname);
            send("Review cart");
          }}
        />
      ) : (
        panel && (
          <Dialog
            key={panel}
            {...{
              panel,
              setPanel: (next) => setPanel(!next && link ? "group" : next),
              state,
              done,
              send,
              busy,
            }}
          />
        )
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
