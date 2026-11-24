<script lang="ts">
  /*
   * The system diagram, drawn from the geometry in lib/diagram.ts. It is
   * rendered into the page at build time; the player (lib/player.ts) then
   * marks nodes and draws traces and packets into the empty layers.
   */
  import {
    VIEW_HEIGHT,
    VIEW_WIDTH,
    boxes,
    bus,
    collections,
    containers,
    edgeNote,
    edges,
  } from '../../lib/diagram';

  let { svg = $bindable() }: { svg?: SVGSVGElement } = $props();
</script>

<svg
  bind:this={svg}
  class="diagram"
  viewBox="0 0 {VIEW_WIDTH} {VIEW_HEIGHT}"
  role="img"
  aria-labelledby="diagram-title"
>
  <title id="diagram-title">
    System diagram: client, NestJS app with its modules and event bus, and MongoDB
  </title>

  <g data-layer="containers">
    {#each containers as zone (zone.title)}
      <g class="container">
        <rect x={zone.x} y={zone.y} width={zone.w} height={zone.h} rx="16" />
        <text class="container-title" x={zone.x + 20} y={zone.y + 28}>{zone.title}</text>
      </g>
    {/each}
  </g>

  <g data-layer="edges">
    <g class="bus" data-node="bus">
      <text class="bus-name" x={bus.label.x} y={bus.label.y}>EVENT BUS</text>
      <path class="bus-rail" d={bus.rail} />
      {#each bus.taps as tap (tap.x)}
        <path class="edge" d={tap.d} />
        <circle class="bus-tap" cx={tap.x} cy={tap.y} r="4.5" />
      {/each}
    </g>
    {#each edges as edge (edge.id)}
      <path class="edge" class:dashed={edge.dashed} d={edge.d} />
    {/each}
    <text class="edge-note" x={edgeNote.x} y={edgeNote.y}>{edgeNote.text}</text>
  </g>

  <g data-layer="nodes">
    {#each boxes as box (box.id)}
      <g class="node" class:module={box.module} data-node={box.id}>
        <rect class="shape" x={box.x} y={box.y} width={box.w} height={box.h} rx="10" />
        <text class="node-label" x={box.x + box.w / 2} y={box.y + box.h / 2 + (box.sub ? -4 : 6)}>
          {box.label}
        </text>
        {#if box.sub}
          <text class="node-sub" x={box.x + box.w / 2} y={box.y + box.h / 2 + 16}>{box.sub}</text>
        {/if}
      </g>
    {/each}
    {#each collections as collection (collection.id)}
      <g class="node collection" data-node={collection.id}>
        <path class="shape" d={collection.shape} />
        <path class="shape-rim" d={collection.rim} />
        <text class="node-label mono" x={collection.labelX} y={collection.labelY}>
          {collection.label}
        </text>
      </g>
    {/each}
  </g>

  <!-- filled by the player while it plays -->
  <g data-layer="traces"></g>
  <g data-layer="packets"></g>
  <g data-layer="measure" visibility="hidden"></g>
</svg>
