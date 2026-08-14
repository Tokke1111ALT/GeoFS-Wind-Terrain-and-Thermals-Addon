# GeoFS Wind, Terrain & Thermals Add-on (v3.9)

A real-time visualization of how wind interacts with terrain in **GeoFS**.

This cross-section shows **ridge lift** combined with **thermals**, with thermal strength represented by color. The calculations are performed dynamically for every location, allowing the system to work anywhere in the world.

## Based On

**GeoFS Wind, Terrain and Thermals**

[![GeoFS Wind, Terrain and Thermals](http://img.youtube.com/vi/v1_17Vm9dVM/0.jpg)](https://www.youtube.com/watch?v=v1_17Vm9dVM)

## About

I've wanted this feature in GeoFS for a very long time, and I finally recreated it as an add-on.

It's not just useful for visualization or experimentation. It also has a practical purpose for **glider pilots**. I added an option to display only the **thermal hotspots**, making it easier to identify areas of rising air and use them while flying.

## Features

- 🌬️ Visualize wind interaction with terrain
- ⛰️ Display ridge lift
- 🔥 Visualize thermal activity
- 🌍 Works anywhere in the world
- 🪂 Thermal-only mode for gliders
- 📊 Real-time calculations
- 🔥 Thermal volume visualization
- 🎯 Adjustable thermal threshold
- ⚙️ Customizable grid and resolution settings
- 🛩️ Great for gliding and finding thermals

## Based on GeoFS Code

This add-on uses GeoFS's existing atmospheric and thermal systems, including:

- `geofs.debug.drawAtmosphere()`
- `weather.getLocalThermal()`
- `geofs.debug.atmosphereSize`
- `geofs.debug.atmosphereResolution`
- GeoFS terrain elevation data
- Cesium 3D primitives for thermal volume visualization

The add-on builds on these systems to provide a more detailed and interactive way to visualize wind, terrain, and thermals.

## Future plans
- On/Off button (its an easy fix but im to tired now lol u can contribute it)
- Overall improvements

## Great for Gliding

The thermal visualization is especially useful for **gliding**. The thermal volume mode makes areas of rising air easier to identify, allowing you to find thermals and use them to gain altitude without an engine.

Have fun soaring! 🛩️

> [!NOTE] 
> ### This only works on *Geofs v3.9* for now.
