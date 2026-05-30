<h1>CSC477 A5: California on Fire</h1>

```js
import {FireMap} from "./components/fireMap.js";
import {createTimelineSlider} from "./components/timelineSlider.js";
import {createCountySearch} from "./components/countySearch.js";
import {observeSteps} from "./components/scrolly.js";
import {html} from "htl";

const fires = await FileAttachment("./data/fires-simplified.geojson").json();
const counties = await FileAttachment("./data/ca-counties.geojson").json();
const state = await FileAttachment("./data/ca-state.geojson").json();
const regionBoundaries = await FileAttachment("./data/ca-wfrtf-regions.geojson").json();
const regions = await FileAttachment("./data/regions.json").json();
```

```js
const storyOrder = ["intro", "northern-california", "sierra-nevada", "central-california", "southern-california", "statewide"];
const regionById = new Map(regions.map((region) => [region.id, region]));
const storyRegions = storyOrder.map((id) => regionById.get(id));
const decades = Array.from(new Set(fires.features.map((feature) => feature.properties.decade))).sort((a, b) => a - b);
const initialRegion = "intro";
const initialTime = decades[0];

const scrolly = html`<section class="scrolly is-intro-active">
  <div class="graphic" aria-label="Interactive California wildfire map">
    <div data-map class="map-shell"></div>
    <div data-timeline class="timeline-shell"></div>
    <div data-search class="search-shell"></div>
  </div>
  <div class="steps">
    ${storyRegions.map((region, index) => html`<section class="step" data-region=${region.id}>
      <p class="step-kicker">${index === 0 ? "Start" : index === storyRegions.length - 1 ? "Final View" : `Region ${index}`}</p>
      <h2>${region.displayName}</h2>
      <p>${region.narrative}</p>
      <p class="key-message">${region.keyMessage}</p>
    </section>`)}
  </div>
</section>`;

display(scrolly);
```

```js
const fireMap = new FireMap(scrolly.querySelector("[data-map]"), {
  fires,
  counties,
  state,
  regionBoundaries,
  regions,
  initialRegion,
  initialTime
});

const timeline = createTimelineSlider(scrolly.querySelector("[data-timeline]"), {
  min: decades[0],
  max: decades[decades.length - 1],
  value: initialTime,
  onChange(value) {
    fireMap.setTime(value);
  }
});

const countySearch = createCountySearch(scrolly.querySelector("[data-search]"), {
  counties,
  onSelect(result) {
    fireMap.focusSearchResult(result);
  },
  onClear() {
    fireMap.clearSearchFocus();
  }
});

function updateScrollyState(regionId) {
  const isIntro = regionId === "intro";
  const isStatewide = regionId === "statewide";
  scrolly.classList.toggle("is-intro-active", isIntro);
  scrolly.classList.toggle("is-map-ui-visible", !isIntro);
  scrolly.classList.toggle("is-statewide-active", isStatewide);

  if (!isStatewide) {
    countySearch.clear({notify: false});
  }
}

const stopObserving = observeSteps(scrolly.querySelectorAll(".step"), (regionId) => {
  updateScrollyState(regionId);
  fireMap.resize();
  fireMap.setRegion(regionId);
});

function handleResize() {
  fireMap.resize();
}

window.addEventListener("resize", handleResize);

invalidation.then(() => {
  stopObserving();
  timeline.destroy();
  countySearch.destroy();
  fireMap.destroy();
  window.removeEventListener("resize", handleResize);
});
```

## Writeup

For this assignment, I knew that I wanted to target techniques that I could also apply to my final project. For that reason, I knew that I wanted to base my visualization on a map of California. I didn't want to stick to housing prices like my final project just because I didn't want them to be too similar, so I thought about things that I could work with instead. I eventually ended up looking into wildfire data. I thought it would be cool to see the history and patterns of wildfires in California over time. A quick Google search led me to this visualization: https://projects.capradio.org/california-fire-history/#5.83/39.304/-121.829 , and I thought that it would be cool to implement this but in a more narrative way. So I decided to use the same base visualization, implemented myself, and add scrollytelling and a bit more of a narrative approach with my take on some other interactive elements as well. I implemented most of the things similarly for the main visualization, but I implemented it with animated scrollytelling that zoomed and highlighted the four different wildfire regions of California as described by the California Wildfire & Forest Resilience Task Force, which is an organization created by the governor's office to help fight wildfires in California. Fire perimeters/burned areas are encoded as polygons on the map, showing shape and size. For temporal encoding, there is a timeline slider with decade intervals--I chose to use decades because I think it makes patterns more clear than the alternative of using single years where far fewer fires take place. In terms of the scrollytelling I implemented, I think that this kind of narrative approach of highlighting the different regions and spoon-feeding it to the user is a more digestible approach compared to the original visualization's approach of just giving the whole map and letting the user explore it. 

I also implemented a couple checkboxes of showing the previous decades' fire outlines and showing the county lines. I decided to have these checkboxes instead of just hardcoding it because I think that there are pros and cons to having them off or on. On one hand, having them disabled is great for seeing things very cleanly. Especially for the previous decades fire outlines, having all of that extra information rendered on the map is a little overwhelming at times; however, I also recognize that the cumulative growth helps to show the patterns of wildfires, so I think it is absolutely necessary to keep it in as an option. I also have a search bar in the final view of the visualization that allows users to search for specific counties to zoom and highlight them in the map. One of the things I decided to do was add tooltips for the fire outlines that contained the data present in the CAL FIRE dataset. One important data reduction step was filtering for fires only above or equal to 1,000 GIS acres. But, even 1,000 GIS acres is tiny on a map as big as California, and like we talked about in class, though, one of the main issues that I thought about when considering this was difficulties in hovering over specific smaller fires. I wanted users to be able to get information about specific fires, and I could have implemented a search for fires but really wanted the emphasis to be on a user actually browsing the map--so the first thing that came to mind was tool tips. The problem with that is that so many of these fires are very small even with the GIS acreage filter, so I implemented nearest neighbor hover for the tooltips to make it far easier to interact with them. I also, of course, implement panning and zooming as well as a county search for users to both quickly and comprehensively look throughout the state for any regions/fires/etc. that they would like to see themselves in the final view. I decided to only add the ability to search for specific counties and to zoom/pan at the very final view of the map to keep the user's choices purposefully minimal during the scrollytelling. I think this helps to make the visualization as a whole digestible before giving the user the freedom to do anything that they want. 

One thing I considered adding was color by decade (like the original visualization), but I found this to be noisy and not super helpful. I also considered animated playback, but it would be harder to control and compare and I don't think that it would add very much useful information or benefit the user much in this case. I also considered basing the opacity of each fire by acres burned, which would encode severity, but small fires would have become hard to see and the large fires already dominate visually.

## Sources

Main visualization based on: https://projects.capradio.org/california-fire-history/#5.83/39.304/-121.829

Wildfire perimeters from CAL FIRE / FRAP’s California Fire Perimeters (1950+): https://services1.arcgis.com/jUJYIo9tSA7EHvfZ/arcgis/rest/services/California_Historic_Fire_Perimeters/FeatureServer/2

County boundaries from the California Open Data / California State Geoportal California County Boundaries and Identifiers: https://services3.arcgis.com/uknczv4rpevve42E/arcgis/rest/services/California_County_Boundaries_and_Identifiers_Blue_Version_view/FeatureServer/1

State outline from the California Open Data State Boundary: https://services3.arcgis.com/fdvHcZVgB2QSRNkL/arcgis/rest/services/State_Boundary/FeatureServer/0

Story region boundaries from the California Wildfire & Forest Resilience Task Force Wildfire and Forest Resilience Task Force Regions: https://www.arcgis.com/home/item.html?id=56bd16208678459bbc5769fc7a98cca0
