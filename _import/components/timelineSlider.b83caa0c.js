export function createTimelineSlider(container, options) {
  const state = {
    min: options.min,
    max: options.max,
    value: options.value,
    onChange: options.onChange
  };

  container.innerHTML = "";

  const root = document.createElement("div");
  root.className = "timeline-control";

  const header = document.createElement("div");
  header.className = "timeline-header";

  const title = document.createElement("div");
  title.className = "timeline-title";
  title.textContent = "Fire Perimeters";

  const decade = document.createElement("div");
  decade.className = "timeline-decade";

  header.append(title, decade);

  const input = document.createElement("input");
  input.className = "timeline-input";
  input.type = "range";
  input.min = String(state.min);
  input.max = String(state.max);
  input.step = "10";
  input.value = String(state.value);
  input.setAttribute("aria-label", "Selected decade");

  const label = document.createElement("div");
  label.className = "timeline-label";

  const extent = document.createElement("div");
  extent.className = "timeline-extent";
  extent.innerHTML = `<span>${state.min}s</span><span>${state.max}s</span>`;

  root.append(header, input, extent, label);
  container.append(root);

  input.addEventListener("input", () => {
    setValue(Number(input.value), {notify: true});
  });

  function setValue(nextValue, setOptions = {}) {
    const notify = setOptions.notify !== false;
    const clamped = clampToDecade(nextValue, state.min, state.max);

    state.value = clamped;
    input.value = String(clamped);
    decade.textContent = `${clamped}s`;
    label.textContent = formatLabel(clamped, state.max);

    if (notify && typeof state.onChange === "function") {
      state.onChange(clamped);
    }
  }

  setValue(state.value, {notify: false});

  return {
    destroy() {
      container.innerHTML = "";
    }
  };
}

function clampToDecade(value, min, max) {
  const rounded = Math.round(value / 10) * 10;
  return Math.max(min, Math.min(max, rounded));
}

function formatLabel(decade, maxDecade) {
  if (decade === maxDecade) {
    return `Showing documented fire perimeters through the ${decade}s to date.`;
  }

  return `Showing documented fire perimeters through the ${decade}s.`;
}
