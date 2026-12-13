"use client";

// The chart renderer.
//
// The renderer turns a visual specification plus its data into pixels. It
// knows nothing about tables, relationships, or the model: by the time a
// visual reaches this component, the data is already grouped and aggregated.
//
// The colour slots come from the theme tokens, so a chart follows the theme
// without the chart knowing that themes exist.

import * as React from "react";
import { memo, useEffect, useRef, useState } from "react";
import * as echarts from "echarts/core";
import { BarChart, LineChart, PieChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

import type { VisualData } from "@/lib/visual/spec";

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  CanvasRenderer,
]);

/** The categorical slots, in the order a series takes them. */
const SERIES_COLOURS = [
  "--chart-1",
  "--chart-2",
  "--chart-3",
  "--chart-4",
  "--chart-5",
  "--chart-6",
  "--chart-7",
  "--chart-8",
];

export interface ChartProps {
  type: string;
  data: VisualData;
  /** A stable id, so the chart is reused rather than rebuilt. */
  chartId: string;
}

/** Reads a CSS custom property from the document. */
function token(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name);
  return value.trim() || fallback;
}

/**
 * Normalises a CSS colour into a form the chart library can paint.
 *
 * The chart library parses colours itself: it understands rgb() and a six
 * digit hex, and drops anything else without a word. A dropped colour leaves
 * the mark in whatever colour happened to be set before, so a gridline meant
 * to be faint comes out solid. The browser reports a translucent token as an
 * eight digit hex, which the library cannot read either, so the alpha is
 * turned into an rgba() value here.
 */
function paintable(value: string, fallback: string): string {
  if (typeof document === "undefined" || !value) return fallback;
  const trimmed = value.trim();

  const translucent = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(
    trimmed,
  );
  if (translucent) {
    const [, r, g, b, a] = translucent;
    return `rgba(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)}, ${
      Math.round((parseInt(a, 16) / 255) * 1000) / 1000
    })`;
  }

  if (/^(#[\da-f]{3}|#[\da-f]{6}|rgb\(|rgba\()/i.test(trimmed)) return trimmed;
  return fallback;
}

/**
 * The categorical slots, in the order a series takes them.
 *
 * A chart is drawn on a canvas, and a canvas cannot resolve a CSS custom
 * property. The slots are read from the theme and handed to the chart as
 * concrete colours, so a theme change repaints the chart without the chart
 * knowing that themes exist.
 */
function seriesColours(): string[] {
  return SERIES_COLOURS.map((name, index) =>
    paintable(token(name, ""), FALLBACK_COLOURS[index]),
  );
}

const FALLBACK_COLOURS = [
  "#257de0",
  "#f47230",
  "#00b894",
  "#f2a600",
  "#ee7fac",
  "#008a17",
  "#6a4ce2",
  "#ec4647",
];

function buildOption(
  type: string,
  data: VisualData,
): echarts.EChartsCoreOption {
  const ink = paintable(token("--foreground", ""), "#191919");
  const muted = paintable(token("--muted-foreground", ""), "#666666");
  const surface = paintable(token("--card", ""), "#ffffff");
  const grid = paintable(token("--border", ""), "#e7e7e7");

  const colours = seriesColours();

  const base = {
    animation: false,
    textStyle: { fontFamily: token("--font-sans", "sans-serif"), color: ink },
    tooltip: {
      trigger: "axis" as const,
      axisPointer: { type: "shadow" as const },
      backgroundColor: surface,
      borderColor: grid,
      textStyle: { color: ink, fontSize: 12 },
    },
  };

  if (type === "pie") {
    return {
      ...base,
      tooltip: { ...base.tooltip, trigger: "item" as const },
      legend: {
        // A pie holds one series and many categories, so the legend names
        // the categories rather than the series. Without it the colour is
        // the only thing that says which slice is which.
        show: data.categories.length > 0,
        bottom: 0,
        icon: "circle",
        itemWidth: 8,
        itemHeight: 8,
        data: data.categories,
        textStyle: { color: muted, fontSize: 12 },
      },
      series: [
        {
          type: "pie",
          radius: ["0%", "62%"],
          center: ["50%", "42%"],
          avoidLabelOverlap: true,
          label: { show: false },
          labelLine: { show: false },
          // A 2px gap in the surface colour separates touching segments.
          itemStyle: { borderColor: surface, borderWidth: 2 },
          data: data.categories.map((category, index) => ({
            name: category,
            value: data.series[0]?.values[index] ?? 0,
            itemStyle: { color: colours[index % colours.length] },
          })),
        },
      ],
    };
  }

  if (type === "line") {
    return {
      ...base,
      grid: { left: 56, right: 16, top: 28, bottom: 36 },
      xAxis: {
        type: "category",
        data: data.categories,
        axisLine: { lineStyle: { color: grid } },
        axisTick: { show: false },
        axisLabel: { color: muted, fontSize: 11 },
      },
      yAxis: {
        type: "value",
        splitNumber: 3,
        maxSplitNumber: 3,
        minInterval: 1,
        splitLine: { lineStyle: { color: grid, width: 1 } },
        axisLabel: {
          color: muted,
          fontSize: 11,
          // A short plot area cannot carry every tick, so the labels that do
          // not fit are dropped rather than drawn on top of each other.
          hideOverlap: true,
          formatter: (value: number) => compactNumber(value),
        },
      },
      legend: {
        show: data.series.length > 1,
        top: 0,
        icon: "circle",
        itemWidth: 8,
        itemHeight: 8,
        textStyle: { color: muted, fontSize: 12 },
      },
      series: data.series.map((series, index) => ({
        type: "line",
        name: series.name,
        data: series.values,
        smooth: false,
        showSymbol: data.categories.length <= 24,
        symbolSize: 8,
        lineStyle: { width: 2 },
        // A 2px ring in the surface colour keeps overlapping markers legible.
        itemStyle: { color: colours[index % colours.length], borderColor: surface, borderWidth: 2 },
      })),
    };
  }

  return {
    ...base,
    grid: { left: 56, right: 16, top: 28, bottom: 36 },
    xAxis: {
      type: "category",
      data: data.categories,
      axisLine: { lineStyle: { color: grid } },
      axisTick: { show: false },
      axisLabel: { color: muted, fontSize: 11 },
    },
    yAxis: {
      type: "value",
      // A short plot area cannot carry five tick labels without them
      // overlapping, so the tick count is bounded and the numbers are
      // written compactly.
      splitNumber: 3,
      maxSplitNumber: 3,
      minInterval: 1,
      splitLine: { lineStyle: { color: grid, width: 1 } },
      axisLabel: {
        color: muted,
        fontSize: 11,
        hideOverlap: true,
        formatter: (value: number) => compactNumber(value),
      },
    },
    legend: {
      show: data.series.length > 1,
      top: 0,
      icon: "circle",
      itemWidth: 8,
      itemHeight: 8,
      textStyle: { color: muted, fontSize: 12 },
    },
    series: data.series.map((series, index) => ({
      type: "bar",
      name: series.name,
      data: series.values,
      barMaxWidth: 24,
      itemStyle: {
        color: colours[index % colours.length],
        // A 4px rounded data-end, square at the baseline.
        borderRadius: [4, 4, 0, 0],
      },
    })),
  };
}

/**
 * The chart itself.
 *
 * The chart is memoised, because selecting a visual redraws the canvas and
 * every chart on it would otherwise be repainted. A chart that is not
 * selected does not change, so it does not need to be drawn again.
 */
export const Chart = memo(function Chart({ type, data, chartId }: ChartProps) {
  const container = useRef<HTMLDivElement | null>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const [themeRevision, setThemeRevision] = useState(0);

  useEffect(() => {
    if (!container.current) return;
    chart.current = echarts.init(container.current, undefined, {
      renderer: "canvas",
    });
    return () => {
      chart.current?.dispose();
      chart.current = null;
    };
  }, []);

  // The chart is drawn on a canvas, so a theme change does not reach it the
  // way it reaches the rest of the page. The theme is watched here, and the
  // chart is repainted when it changes.
  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => setThemeRevision((value) => value + 1));
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!chart.current) return;
    chart.current.setOption(buildOption(type, data), true);
  }, [type, data, themeRevision]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(() => chart.current?.resize());
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={container}
      data-testid={`chart-${chartId}`}
      className="size-full"
      role="img"
      aria-label={describeChart(type, data)}
    />
  );
});

/** Writes a number the way an axis tick should: 0, 12K, 4.2M. */
function compactNumber(value: number): string {
  const absolute = Math.abs(value);
  if (absolute >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (absolute >= 1_000) return `${trim(value / 1_000)}K`;
  return String(value);
}

function trim(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function describeChart(type: string, data: VisualData): string {
  const series = data.series.map((entry) => entry.name).join(", ");
  return `A ${type} chart of ${data.categories.length} categories showing ${series}.`;
}
