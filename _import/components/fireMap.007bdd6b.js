import * as d3 from "../../_node/d3@7.9.0/index.ca4e4e1f.js";
import {createCaliforniaProjection, featureCollection, fitProjectionState} from "./projection.4e2c48c6.js";

export class FireMap {
  constructor(container, options) {
    this.container = container;
    this.fires = options.fires;
    this.counties = options.counties;
    this.state = options.state;
    this.regionBoundaries = options.regionBoundaries || featureCollection([]);
    this.regions = options.regions;
    this.activeRegion = options.initialRegion || "intro";
    this.searchFocus = null;
    this.selectedTime = options.initialTime;
    this.regionById = new Map(this.regions.map((region) => [region.id, region]));
    this.regionFeatureById = new Map(this.regionBoundaries.features.map((feature) => [feature.properties.id, feature]));
    this.featuresByDecade = d3.group(this.fires.features, (feature) => feature.properties.decade);
    this.decades = Array.from(this.featuresByDecade.keys()).sort((a, b) => a - b);
    this.showPreviousDecades = true;
    this.showCountyLines = true;
    this.width = 0;
    this.height = 0;
    this.pixelRatio = window.devicePixelRatio || 1;
    this.isTransitioning = false;
    this.transitionId = 0;
    this.hoverRadius = 34;
    this.hoverSegmentSpacing = 26;
    this.maxHoverTargetsPerFire = 220;
    this.hoverTargets = [];
    this.hoverDelaunay = null;
    this.hoveredFireId = null;
    this.zoomBaseState = null;
    this.isResettingZoomTransform = false;
    this.handlePointerMove = (event) => this.onPointerMove(event);
    this.handlePointerLeave = () => this.hideTooltip();

    this.container.classList.add("fire-map");
    this.container.innerHTML = "";

    this.stage = document.createElement("div");
    this.stage.className = "map-stage";
    this.container.append(this.stage);

    this.canvas = document.createElement("canvas");
    this.canvas.className = "fire-canvas";
    this.context = this.canvas.getContext("2d");

    this.stage.append(this.canvas);

    this.svg = d3.select(this.stage)
      .append("svg")
      .attr("class", "map-svg")
      .attr("role", "img")
      .attr("aria-label", "Map of California wildfire perimeters");

    this.regionLayer = this.svg.append("g").attr("class", "task-force-region-layer");
    this.searchAreaLayer = this.svg.append("g").attr("class", "search-area-layer");
    this.currentFireLayer = this.svg.append("g").attr("class", "current-fire-layer");
    this.countyLayer = this.svg.append("g").attr("class", "county-layer");
    this.stateLayer = this.svg.append("g").attr("class", "state-layer");

    this.status = document.createElement("div");
    this.status.className = "map-status";
    this.container.append(this.status);

    this.controls = this.createLayerControls();
    this.container.append(this.controls);

    this.tooltip = document.createElement("div");
    this.tooltip.className = "fire-tooltip";
    this.tooltip.setAttribute("role", "status");
    this.tooltip.setAttribute("aria-live", "polite");
    this.container.append(this.tooltip);

    this.container.addEventListener("pointermove", this.handlePointerMove);
    this.container.addEventListener("pointerleave", this.handlePointerLeave);

    this.projection = createCaliforniaProjection(this.getRegionFeature(this.activeRegion), 640, 720);
    this.path = d3.geoPath(this.projection);
    this.zoomBehavior = this.createZoomBehavior();
    this.zoomSelection = d3.select(this.stage).call(this.zoomBehavior);

    this.countyPaths = this.countyLayer
      .selectAll("path")
      .data(this.counties.features)
      .join("path")
      .attr("class", "county");

    this.regionPaths = this.regionLayer
      .selectAll("path")
      .data(this.regionBoundaries.features)
      .join("path")
      .attr("class", "task-force-region");

    this.statePaths = this.stateLayer
      .selectAll("path")
      .data(this.state.features)
      .join("path")
      .attr("class", "state-outline");

    this.resize();
  }

  setRegion(regionId) {
    if (!this.regionById.has(regionId)) return;
    if (regionId !== "statewide") {
      this.searchFocus = null;
    }

    if (regionId === this.activeRegion) {
      const stats = this.getStats();
      this.updateStatus(stats);
      this.updateSearchFocusLayer();
      return;
    }

    this.activeRegion = regionId;
    this.updateRegionStyles();
    this.transitionProjection(this.getRegionFeature(regionId), 650);
  }

  setTime(value) {
    this.selectedTime = value;
    this.hideTooltip();
    this.render();
  }

  focusSearchResult(result) {
    if (!result || this.activeRegion !== "statewide") return;

    this.searchFocus = result;
    this.hideTooltip();
    this.updateSearchFocusLayer();
    this.transitionProjection(this.getSearchFocusFeature(result), 1200);
  }

  clearSearchFocus() {
    if (!this.searchFocus) return;

    this.searchFocus = null;
    this.hideTooltip();
    this.updateSearchFocusLayer();

    if (this.activeRegion === "statewide") {
      this.transitionProjection(this.state, 1200);
    } else {
      this.render();
    }
  }

  createZoomBehavior() {
    return d3.zoom()
      .scaleExtent([1, 8])
      .filter((event) => this.shouldHandleMapZoom(event))
      .on("start", () => {
        if (!this.isResettingZoomTransform && this.activeRegion === "statewide") {
          this.container.classList.add("is-map-zooming");
        }
      })
      .on("zoom", (event) => this.handleMapZoom(event))
      .on("end", () => {
        this.container.classList.remove("is-map-zooming");
      });
  }

  shouldHandleMapZoom(event) {
    if (this.activeRegion !== "statewide" || this.isTransitioning) return false;
    if (event.target?.closest?.(".map-layer-controls, .map-status, .fire-tooltip, .timeline-shell, .search-shell")) return false;
    if (event.button) return false;
    return !event.ctrlKey || event.type === "wheel";
  }

  handleMapZoom(event) {
    if (this.isResettingZoomTransform || this.activeRegion !== "statewide" || !this.zoomBaseState) return;

    const transform = event.transform;
    const base = this.zoomBaseState;
    this.projection
      .scale(base.scale * transform.k)
      .translate([
        base.translate[0] * transform.k + transform.x,
        base.translate[1] * transform.k + transform.y
      ]);

    this.hideTooltip();
    this.render();
  }

  updateZoomExtent() {
    if (!this.zoomBehavior) return;

    this.zoomBehavior
      .extent([[0, 0], [this.width, this.height]])
      .translateExtent([[0, 0], [this.width, this.height]]);
  }

  setZoomBaseToCurrent(resetTransform = true) {
    this.zoomBaseState = {
      scale: this.projection.scale(),
      translate: [...this.projection.translate()]
    };

    if (!resetTransform || !this.zoomSelection || !this.zoomBehavior) return;

    this.isResettingZoomTransform = true;
    this.zoomSelection.call(this.zoomBehavior.transform, d3.zoomIdentity);
    this.isResettingZoomTransform = false;
  }

  resize() {
    const bounds = this.stage.getBoundingClientRect();
    this.width = Math.max(320, Math.round(bounds.width || 640));
    this.height = Math.max(420, Math.round(bounds.height || 720));
    this.pixelRatio = window.devicePixelRatio || 1;

    this.canvas.width = Math.round(this.width * this.pixelRatio);
    this.canvas.height = Math.round(this.height * this.pixelRatio);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;

    this.svg
      .attr("width", this.width)
      .attr("height", this.height)
      .attr("viewBox", `0 0 ${this.width} ${this.height}`);

    this.updateZoomExtent();
    const fitted = fitProjectionState(this.getProjectionFeature(), this.width, this.height, this.getPadding());
    this.projection.scale(fitted.scale).translate(fitted.translate);
    this.setZoomBaseToCurrent();
    this.render();
  }

  destroy() {
    d3.select(this.container).interrupt("projection");
    this.container.removeEventListener("pointermove", this.handlePointerMove);
    this.container.removeEventListener("pointerleave", this.handlePointerLeave);
    this.container.innerHTML = "";
  }

  getRegionFeature(regionId) {
    if (regionId === "intro" || regionId === "statewide") {
      return this.state;
    }

    const regionFeature = this.regionFeatureById.get(regionId);

    if (!regionFeature) return this.state;
    return featureCollection([regionFeature]);
  }

  getProjectionFeature() {
    if (this.activeRegion === "statewide" && this.searchFocus) {
      return this.getSearchFocusFeature(this.searchFocus);
    }

    return this.getRegionFeature(this.activeRegion);
  }

  getSearchFocusFeature(result) {
    if (result?.type === "county" && result.geometry) {
      return featureCollection([{
        type: "Feature",
        properties: {
          id: result.id,
          name: result.label
        },
        geometry: result.geometry
      }]);
    }

    return this.state;
  }

  getPadding() {
    if (this.activeRegion === "statewide" && this.searchFocus) {
      return Math.min(this.width, this.height) * 0.18;
    }

    if (this.activeRegion === "intro" || this.activeRegion === "statewide") {
      return Math.min(this.width, this.height) * 0.08;
    }

    return Math.min(this.width, this.height) * 0.12;
  }

  transitionProjection(feature, duration) {
    const transitionId = this.transitionId + 1;
    this.transitionId = transitionId;

    d3.select(this.container).interrupt("projection");

    const target = fitProjectionState(feature, this.width, this.height, this.getPadding());
    const startScale = this.projection.scale();
    const startTranslate = this.projection.translate();
    const scale = d3.interpolateNumber(startScale, target.scale);
    const translate = d3.interpolateArray(startTranslate, target.translate);

    this.isTransitioning = true;
    this.hideTooltip();
    this.fadeFireCanvas(0, Math.min(220, duration * 0.45));

    d3.select(this.container)
      .transition("projection")
      .duration(duration)
      .ease(d3.easeCubicOut)
      .tween("projection", () => {
        return (t) => {
          this.projection.scale(scale(t)).translate(translate(t));
          this.render();
        };
      })
      .on("end", () => {
        if (transitionId !== this.transitionId) return;
        this.isTransitioning = false;
        d3.select(this.canvas)
          .interrupt("fire-opacity")
          .style("opacity", 0);
        this.setZoomBaseToCurrent();
        this.render();
        this.fadeFireCanvas(1, 700);
      })
      .on("interrupt", () => {
        if (transitionId !== this.transitionId) return;
        this.isTransitioning = false;
        this.setZoomBaseToCurrent();
        this.render();
        this.fadeFireCanvas(1, 140);
      });
  }

  render() {
    this.path.projection(this.projection);
    this.drawFires();
    this.updateCurrentFireLayer();
    this.updateHoverIndex();

    this.regionPaths.attr("d", this.path);
    this.countyPaths.attr("d", this.path);
    this.statePaths.attr("d", this.path);
    this.updateRegionStyles();
    this.updateCountyStyles();
    this.updateZoomMode();
    this.updateSearchFocusLayer();
    const stats = this.getStats();
    this.updateStatus(stats);
  }

  updateZoomMode() {
    this.container.classList.toggle("is-map-zoom-enabled", this.activeRegion === "statewide");
  }

  updateRegionStyles() {
    const isStoryRegion = this.regionFeatureById.has(this.activeRegion);
    const showStatewideRegions = this.activeRegion === "statewide";

    this.regionPaths
      .classed("is-active", (region) => {
        return isStoryRegion && region.properties.id === this.activeRegion;
      })
      .classed("is-muted", (region) => {
        return isStoryRegion && region.properties.id !== this.activeRegion;
      })
      .classed("is-statewide", showStatewideRegions);
  }

  updateCountyStyles() {
    this.countyLayer.attr("display", this.showCountyLines ? null : "none");

    this.countyPaths
      .classed("is-active", false)
      .classed("is-muted", false);
  }

  updateSearchFocusLayer() {
    const countyFocus = this.activeRegion === "statewide" && this.searchFocus?.type === "county"
      ? [this.searchFocus]
      : [];

    this.searchAreaLayer
      .selectAll("path")
      .data(countyFocus, (result) => result.id)
      .join(
        (enter) => enter.append("path").attr("class", "search-county-focus"),
        (update) => update,
        (exit) => exit.remove()
      )
      .attr("d", (result) => this.path({
        type: "Feature",
        properties: {},
        geometry: result.geometry
      }));
  }

  drawFires() {
    if (this.isTransitioning) return;

    const context = this.context;

    context.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    context.clearRect(0, 0, this.width, this.height);
    context.lineJoin = "round";
    context.lineCap = "round";

    if (this.activeRegion === "intro") {
      return;
    }

    if (this.showPreviousDecades) {
      const firePath = d3.geoPath(this.projection, context);
      for (const decade of this.getPreviousLayerDecades()) {
        this.drawFireLayer(context, firePath, decade);
      }
    }

    context.globalAlpha = 1;
    context.lineWidth = 1;
  }

  fadeFireCanvas(opacity, duration) {
    d3.select(this.canvas)
      .interrupt("fire-opacity")
      .transition("fire-opacity")
      .duration(duration)
      .ease(d3.easeCubicOut)
      .style("opacity", opacity);
  }

  getPreviousLayerDecades() {
    return this.decades.filter((decade) => decade < this.selectedTime);
  }

  drawFireLayer(context, path, decade) {
    const style = this.getFireLayerStyle();
    const features = this.featuresByDecade.get(decade) || [];

    for (const feature of features) {
      if (!this.isActiveFire(feature)) continue;

      context.beginPath();
      path(feature);

      if (style.stroke && style.strokeAlpha > 0) {
        context.globalAlpha = style.strokeAlpha;
        context.strokeStyle = style.stroke;
        context.lineWidth = style.lineWidth || 0.45;
        context.stroke();
      }
    }
  }

  getFireLayerStyle() {
    return {
      stroke: "#c95b2a",
      strokeAlpha: 0.46,
      lineWidth: 0.68
    };
  }

  isVisibleByTime(feature) {
    return feature.properties.year <= this.selectedTime + 9;
  }

  isActiveFire(feature) {
    if (this.activeRegion === "intro" || this.activeRegion === "statewide") {
      return true;
    }

    return feature.properties.regionId === this.activeRegion;
  }

  getCurrentDecadeFires() {
    if (this.activeRegion === "intro") return [];

    return this.fires.features.filter((feature) => {
      return this.isActiveFire(feature) && feature.properties.decade === this.selectedTime;
    });
  }

  updateCurrentFireLayer() {
    this.currentFireLayer
      .selectAll("path")
      .data(this.getCurrentDecadeFires(), (feature) => feature.properties.id)
      .join(
        (enter) => enter.append("path").attr("class", "current-fire"),
        (update) => update,
        (exit) => exit.remove()
      )
      .attr("d", (feature) => this.projectGeometryPath(feature.geometry))
      .attr("fill-opacity", 0.42)
      .attr("stroke-opacity", 1)
      .classed("is-hovered", (feature) => feature.properties.id === this.hoveredFireId);
  }

  updateHoverIndex() {
    this.hoverTargets = [];
    this.hoverDelaunay = null;

    if (this.isTransitioning) return;

    for (const feature of this.getCurrentDecadeFires()) {
      this.hoverTargets.push(...this.getHoverTargetsForFeature(feature));
    }

    if (!this.hoverTargets.length) return;

    this.hoverDelaunay = d3.Delaunay.from(
      this.hoverTargets,
      (target) => target.x,
      (target) => target.y
    );
  }

  getHoverTargetsForFeature(feature) {
    const targets = [];
    const centroid = this.path.centroid(feature);

    this.addHoverTarget(targets, feature, centroid);

    for (const ring of this.getGeometryRings(feature.geometry)) {
      if (targets.length >= this.maxHoverTargetsPerFire) break;
      this.addHoverTargetsForRing(targets, feature, ring);
    }

    return targets;
  }

  addHoverTargetsForRing(targets, feature, ring) {
    if (!Array.isArray(ring) || ring.length < 2) return;

    for (let index = 0; index < ring.length - 1; index += 1) {
      if (targets.length >= this.maxHoverTargetsPerFire) return;

      const start = this.projection(ring[index]);
      const end = this.projection(ring[index + 1]);

      if (!this.isFinitePoint(start) || !this.isFinitePoint(end)) continue;

      const segmentLength = Math.hypot(end[0] - start[0], end[1] - start[1]);
      const steps = Math.max(1, Math.ceil(segmentLength / this.hoverSegmentSpacing));

      for (let step = 0; step < steps; step += 1) {
        if (targets.length >= this.maxHoverTargetsPerFire) return;

        const t = step / steps;
        this.addHoverTarget(targets, feature, [
          start[0] + (end[0] - start[0]) * t,
          start[1] + (end[1] - start[1]) * t
        ]);
      }
    }
  }

  addHoverTarget(targets, feature, point) {
    if (!this.isFinitePoint(point)) return;

    targets.push({
      feature,
      x: point[0],
      y: point[1]
    });
  }

  getGeometryRings(geometry) {
    if (!geometry) return [];

    if (geometry.type === "Polygon") {
      return geometry.coordinates;
    }

    if (geometry.type === "MultiPolygon") {
      return geometry.coordinates.flat();
    }

    return [];
  }

  isFinitePoint(point) {
    return Boolean(point && Number.isFinite(point[0]) && Number.isFinite(point[1]));
  }

  onPointerMove(event) {
    if (this.shouldIgnorePointerEvent(event)) {
      this.hideTooltip();
      return;
    }

    if (this.isTransitioning || !this.hoverDelaunay || !this.hoverTargets.length) {
      this.hideTooltip();
      return;
    }

    const [stageX, stageY] = d3.pointer(event, this.stage);
    const index = this.hoverDelaunay.find(stageX, stageY);
    const target = this.hoverTargets[index];

    if (!target) {
      this.hideTooltip();
      return;
    }

    const dx = stageX - target.x;
    const dy = stageY - target.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance > this.hoverRadius) {
      this.hideTooltip();
      return;
    }

    const [containerX, containerY] = d3.pointer(event, this.container);
    this.showTooltip(target.feature, containerX, containerY);
  }

  shouldIgnorePointerEvent(event) {
    return Boolean(event.target.closest(".map-layer-controls, .map-status, .fire-tooltip"));
  }

  showTooltip(feature, x, y) {
    const fireId = feature.properties.id;

    if (this.hoveredFireId !== fireId) {
      this.hoveredFireId = fireId;
      this.updateHoveredFireStyles();
      this.tooltip.innerHTML = this.getTooltipHtml(feature);
    }

    this.tooltip.classList.add("is-visible");
    this.positionTooltip(x, y);
  }

  hideTooltip() {
    if (this.hoveredFireId) {
      this.hoveredFireId = null;
      this.updateHoveredFireStyles();
    }

    if (this.tooltip) {
      this.tooltip.classList.remove("is-visible");
    }
  }

  updateHoveredFireStyles() {
    this.currentFireLayer
      .selectAll("path")
      .classed("is-hovered", (feature) => feature.properties.id === this.hoveredFireId);
  }

  positionTooltip(x, y) {
    const offset = 18;
    const padding = 12;

    this.tooltip.style.left = `${x + offset}px`;
    this.tooltip.style.top = `${y + offset}px`;

    const tooltipBounds = this.tooltip.getBoundingClientRect();
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;

    let left = x + offset;
    let top = y - tooltipBounds.height / 2;

    if (left + tooltipBounds.width + padding > width) {
      left = x - tooltipBounds.width - offset;
    }

    if (top < padding) {
      top = padding;
    }

    if (top + tooltipBounds.height + padding > height) {
      top = height - tooltipBounds.height - padding;
    }

    this.tooltip.style.left = `${Math.max(padding, left)}px`;
    this.tooltip.style.top = `${Math.max(padding, top)}px`;
  }

  getTooltipHtml(feature) {
    const properties = feature.properties;
    const rows = this.getTooltipRows(properties);

    return `
      <p class="fire-tooltip-kicker">Selected decade fire</p>
      <h3>${this.escapeHtml(properties.name)}</h3>
      <p class="fire-tooltip-meta">${this.escapeHtml(properties.county)} county · ${properties.year}</p>
      <dl>
        ${rows.map((row) => `
          <dt>${this.escapeHtml(row[0])}</dt>
          <dd>${this.escapeHtml(row[1])}</dd>
        `).join("")}
      </dl>
    `;
  }

  getTooltipRows(properties) {
    const rows = [
      ["GIS acres", this.formatNumber(properties.acres)],
      ["Agency / unit", [properties.agency, properties.unit].filter(Boolean).join(" / ")],
      ["Cause", properties.causeLabel],
      ["Alarm", this.formatDate(properties.alarmDate)],
      ["Contained", this.formatDate(properties.containmentDate)],
      ["Duration", this.formatDuration(properties.durationDays)]
    ];

    if (properties.complexName && properties.complexName !== properties.name) {
      rows.push(["Complex", properties.complexName]);
    }

    return rows.filter((row) => row[1]);
  }

  formatNumber(value) {
    if (!Number.isFinite(value)) return null;
    return Math.round(value).toLocaleString();
  }

  formatDate(value) {
    if (!value) return null;

    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return value;

    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric"
    });
  }

  formatDuration(value) {
    if (!Number.isFinite(value)) return null;

    if (value === 1) return "1 day";
    return `${value.toLocaleString()} days`;
  }

  escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll("\"", "&quot;")
      .replaceAll("'", "&#039;");
  }

  projectGeometryPath(geometry) {
    if (!geometry) return "";

    if (geometry.type === "Polygon") {
      return this.projectPolygonPath(geometry.coordinates);
    }

    if (geometry.type === "MultiPolygon") {
      return geometry.coordinates
        .map((polygon) => this.projectPolygonPath(polygon))
        .join("");
    }

    return "";
  }

  projectPolygonPath(polygon) {
    return polygon
      .map((ring) => this.projectRingPath(ring))
      .join("");
  }

  projectRingPath(ring) {
    const points = ring
      .map((coordinate) => this.projection(coordinate))
      .filter((point) => point && Number.isFinite(point[0]) && Number.isFinite(point[1]));

    if (points.length < 3) return "";

    const commands = points.map((point, index) => {
      const prefix = index === 0 ? "M" : "L";
      return `${prefix}${point[0].toFixed(2)},${point[1].toFixed(2)}`;
    });

    return `${commands.join("")}Z`;
  }

  getStats() {
    const region = this.regionById.get(this.activeRegion);
    const scopedFires = this.fires.features.filter((feature) => this.isActiveFire(feature));
    const visibleFires = scopedFires.filter((feature) => this.isVisibleByTime(feature));
    const decadeFires = visibleFires.filter((feature) => feature.properties.decade === this.selectedTime);
    const acres = d3.sum(visibleFires, (feature) => feature.properties.acres);

    return {
      region,
      visibleCount: visibleFires.length,
      decadeCount: decadeFires.length,
      acres,
      searchFocus: this.activeRegion === "statewide" ? this.searchFocus : null
    };
  }

  updateStatus(stats) {
    const region = stats.region;

    if (this.activeRegion === "intro") {
      this.status.innerHTML = `
        <p class="map-region">${region.displayName}</p>
        <p class="map-detail">County outlines frame the statewide fire record before the story moves through the Task Force regions.</p>
      `;
      this.syncLayerControlHeight();
      return;
    }

    const focusText = stats.searchFocus
      ? `<p class="map-detail map-focus-detail">Focused on ${this.escapeHtml(stats.searchFocus.label)}.</p>`
      : "";

    this.status.innerHTML = `
      <p class="map-region">${region.displayName}</p>
      <p class="map-detail">${stats.visibleCount.toLocaleString()} fires through the ${this.selectedTime}s; ${stats.decadeCount.toLocaleString()} in the selected decade; ${Math.round(stats.acres).toLocaleString()} cumulative GIS acres.</p>
      ${focusText}
    `;

    this.syncLayerControlHeight();
  }

  syncLayerControlHeight() {
    if (!this.status || !this.controls) return;

    const statusHeight = Math.ceil(this.status.getBoundingClientRect().height);
    if (statusHeight > 0) {
      this.controls.style.height = `${statusHeight}px`;
      this.container.parentElement?.style.setProperty("--map-overlay-box-height", `${statusHeight}px`);
    }
  }

  createLayerControls() {
    const controls = document.createElement("fieldset");
    controls.className = "map-layer-controls";
    controls.innerHTML = `
      <label>
        <input type="checkbox" name="previous-decades" checked>
        <span>Show fire outlines of previous decades</span>
      </label>
      <label>
        <input type="checkbox" name="county-lines" checked>
        <span>Show county lines</span>
      </label>
    `;

    const previousDecadesInput = controls.querySelector("input[name='previous-decades']");
    const countyLinesInput = controls.querySelector("input[name='county-lines']");

    previousDecadesInput.addEventListener("change", () => {
      this.showPreviousDecades = previousDecadesInput.checked;
      this.render();
    });

    countyLinesInput.addEventListener("change", () => {
      this.showCountyLines = countyLinesInput.checked;
      this.updateCountyStyles();
    });

    return controls;
  }
}
