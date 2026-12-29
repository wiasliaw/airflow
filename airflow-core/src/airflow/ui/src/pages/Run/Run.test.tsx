/*!
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
import type { PropsWithChildren } from "react";

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type * as OpenapiQueries from "openapi/queries";
import type { DAGRunResponse } from "openapi/requests/types.gen";

import { NavTabs, type NavTab } from "src/layouts/Details/NavTabs";

import { TimezoneProvider } from "src/context/timezone";
import i18n from "src/i18n/config";
import { BaseWrapper } from "src/utils/Wrapper";

import { Run } from "./Run";

vi.mock("openapi/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof OpenapiQueries>();

  return {
    ...actual,
    useDagRunServiceGetDagRun: vi.fn(() => ({ data: undefined, error: null, isLoading: false })),
    useDeadlinesServiceGetDeadlines: vi.fn(),
  };
});
vi.mock("src/hooks/usePluginTabs", () => ({ usePluginTabs: vi.fn(() => []) }));
vi.mock("src/layouts/Details/DetailsPanel", () => ({
  DetailsPanel: ({ children, tabs }: PropsWithChildren<{ readonly tabs: Array<NavTab> }>) => (
    <>
      {children}
      <NavTabs tabs={tabs} />
    </>
  ),
}));
vi.mock("src/utils", async () => {
  const actual = await vi.importActual("src/utils");

  return { ...actual, useAutoRefresh: vi.fn(() => false), useDocumentTitle: vi.fn() };
});

const { useDagRunServiceGetDagRun, useDeadlinesServiceGetDeadlines } = await import("openapi/queries");

describe("Run", () => {
  it.each([
    { tabCount: 0, totalEntries: 0 },
    { tabCount: 1, totalEntries: 1 },
  ])(
    "shows the Callbacks tab only when the run has callbacks ($totalEntries)",
    ({ tabCount, totalEntries }) => {
      vi.mocked(useDeadlinesServiceGetDeadlines).mockReturnValue({
        data: { deadlines: [], total_entries: totalEntries },
      } as unknown as ReturnType<typeof useDeadlinesServiceGetDeadlines>);

      render(
        <BaseWrapper>
          <MemoryRouter initialEntries={["/dags/my_dag/runs/run_1"]}>
            <Routes>
              <Route element={<Run />} path="/dags/:dagId/runs/:runId" />
            </Routes>
          </MemoryRouter>
        </BaseWrapper>,
      );

      expect(screen.queryAllByTitle(i18n.t("dag:tabs.callbacks"))).toHaveLength(tabCount);
      expect(screen.getByTitle(i18n.t("dag:tabs.assetEvents"))).toBeInTheDocument();
    },
  );
});

const renderRun = () => {
  vi.mocked(useDeadlinesServiceGetDeadlines).mockReturnValue({
    data: { deadlines: [], total_entries: 0 },
  } as unknown as ReturnType<typeof useDeadlinesServiceGetDeadlines>);

  render(
    <BaseWrapper>
      <MemoryRouter initialEntries={["/dags/my_dag/runs/run_1"]}>
        <Routes>
          <Route element={<Run />} path="/dags/:dagId/runs/:runId" />
        </Routes>
      </MemoryRouter>
    </BaseWrapper>,
  );
};

describe("Run header", () => {
  // Without this the card is absent while loading and appears beneath the tabs when the run
  // arrives, pushing everything below it down.
  it("holds the card's space while the run loads", () => {
    vi.mocked(useDagRunServiceGetDagRun).mockReturnValue({
      data: undefined,
      error: null,
      isLoading: true,
    } as unknown as ReturnType<typeof useDagRunServiceGetDagRun>);

    renderRun();

    expect(screen.getByTestId("header-card-skeleton")).toBeVisible();
    expect(screen.queryByTestId("header-card")).not.toBeInTheDocument();
  });

  it("says why the run could not be loaded, keeping the id from the URL", () => {
    vi.mocked(useDagRunServiceGetDagRun).mockReturnValue({
      data: undefined,
      error: new Error("request failed"),
      isLoading: false,
    } as unknown as ReturnType<typeof useDagRunServiceGetDagRun>);

    renderRun();

    expect(screen.getByTestId("error-alert")).toHaveTextContent("request failed");
    expect(screen.getByTestId("header-card")).toHaveTextContent("run_1");
  });

  // The route element stays mounted when only :runId changes, so a failure held for one run must
  // not be shown against the next while that one loads.
  it("drops the previous run's failure when moving to another run", () => {
    // React Query keeps one error object until the next fetch; a fresh one per render never settles.
    const runOneError = new Error("run_1 not found");

    vi.mocked(useDagRunServiceGetDagRun).mockImplementation(
      ({ dagRunId }) =>
        (dagRunId === "run_1"
          ? { data: undefined, error: runOneError, isLoading: false }
          : { data: undefined, error: null, isLoading: true }) as unknown as ReturnType<
          typeof useDagRunServiceGetDagRun
        >,
    );
    vi.mocked(useDeadlinesServiceGetDeadlines).mockReturnValue({
      data: { deadlines: [], total_entries: 0 },
    } as unknown as ReturnType<typeof useDeadlinesServiceGetDeadlines>);

    render(
      <BaseWrapper>
        <MemoryRouter initialEntries={["/dags/my_dag/runs/run_1"]}>
          <Link to="/dags/my_dag/runs/run_2">next run</Link>
          <Routes>
            <Route element={<Run />} path="/dags/:dagId/runs/:runId" />
          </Routes>
        </MemoryRouter>
      </BaseWrapper>,
    );

    expect(screen.getByTestId("error-alert")).toHaveTextContent("run_1 not found");

    fireEvent.click(screen.getByText("next run"));

    expect(screen.queryByTestId("error-alert")).not.toBeInTheDocument();
    expect(screen.getByTestId("header-card-skeleton")).toBeVisible();
  });

  it("leaves the tabs reachable when the run fails, since its data may outlive it", () => {
    vi.mocked(useDagRunServiceGetDagRun).mockReturnValue({
      data: undefined,
      error: new Error("request failed"),
      isLoading: false,
    } as unknown as ReturnType<typeof useDagRunServiceGetDagRun>);

    renderRun();

    expect(screen.getByTitle(i18n.t("dag:tabs.assetEvents"))).toBeInTheDocument();
  });

  // A failure outranks the skeleton, so a fetch still in flight cannot put the skeleton back over
  // what the header already said. useStickyError.test.ts covers holding that failure across the
  // refetch that clears it.
  it("keeps the failure visible while a retry is in flight", () => {
    vi.mocked(useDagRunServiceGetDagRun).mockReturnValue({
      data: undefined,
      error: new Error("request failed"),
      isLoading: true,
    } as unknown as ReturnType<typeof useDagRunServiceGetDagRun>);

    renderRun();

    expect(screen.getByTestId("error-alert")).toHaveTextContent("request failed");
    expect(screen.queryByTestId("header-card-skeleton")).not.toBeInTheDocument();
  });
});

const baseDagRun = {
  bundle_version: null,
  conf: {},
  dag_display_name: "my_dag",
  dag_id: "my_dag",
  dag_run_id: "run_1",
  dag_versions: [],
  data_interval_end: null,
  data_interval_start: null,
  duration: null,
  end_date: null,
  last_scheduling_decision: null,
  logical_date: null,
  note: null,
  partition_date: null,
  partition_key: null,
  queued_at: null,
  run_after: "2025-01-01T00:00:00Z",
  run_type: "manual",
  start_date: null,
  state: "success",
  triggered_by: null,
  triggering_user_name: null,
} satisfies Partial<DAGRunResponse> as unknown as DAGRunResponse;

const notedRun = { ...baseDagRun, note: "First note" };
const unnotedRun = { ...baseDagRun, dag_run_id: "run_2" };

// Stands in for React Query handing back whatever run the URL asks for, cached or freshly fetched.
let runsById: Record<string, DAGRunResponse> = {};

// MemoryRouter keeps its history across a rerender, so the URL only changes through the links.
const RunSwitcher = () => (
  <>
    <Link to="/dags/my_dag/runs/run_1">run 1</Link>
    <Link to="/dags/my_dag/runs/run_2">run 2</Link>
    <Routes>
      <Route element={<Run />} path="/dags/:dagId/runs/:runId" />
    </Routes>
  </>
);

const renderRunSwitcher = (runs: Array<DAGRunResponse>) => {
  runsById = Object.fromEntries(runs.map((run) => [run.dag_run_id, run]));
  vi.mocked(useDagRunServiceGetDagRun).mockImplementation(
    ({ dagRunId }) =>
      ({ data: runsById[dagRunId], error: null, isLoading: false }) as unknown as ReturnType<
        typeof useDagRunServiceGetDagRun
      >,
  );
  vi.mocked(useDeadlinesServiceGetDeadlines).mockReturnValue({
    data: { deadlines: [], total_entries: 0 },
  } as unknown as ReturnType<typeof useDeadlinesServiceGetDeadlines>);

  const { rerender } = render(
    <BaseWrapper>
      <MemoryRouter initialEntries={["/dags/my_dag/runs/run_1"]}>
        <TimezoneProvider>
          <RunSwitcher />
        </TimezoneProvider>
      </MemoryRouter>
    </BaseWrapper>,
  );

  return (nextRuns: Array<DAGRunResponse>) => {
    runsById = Object.fromEntries(nextRuns.map((run) => [run.dag_run_id, run]));
    rerender(
      <BaseWrapper>
        <MemoryRouter initialEntries={["/dags/my_dag/runs/run_1"]}>
          <TimezoneProvider>
            <RunSwitcher />
          </TimezoneProvider>
        </MemoryRouter>
      </BaseWrapper>,
    );
  };
};

const goToRun = (label: string) => fireEvent.click(screen.getByText(label));

const placeholder = () => screen.getByRole("button", { name: i18n.t("common:note.placeholder") });

describe("Run note", () => {
  it("shows the selected run's note when switching to a run without one and back", () => {
    renderRunSwitcher([notedRun, unnotedRun]);

    expect(screen.getByText("First note")).toBeVisible();

    goToRun("run 2");
    expect(screen.queryByText("First note")).not.toBeInTheDocument();
    expect(placeholder()).toBeVisible();

    goToRun("run 1");
    expect(screen.getByText("First note")).toBeVisible();
  });

  it("shows the selected run's note when switching between two runs that both have one", () => {
    renderRunSwitcher([notedRun, { ...unnotedRun, note: "Second note" }]);

    expect(screen.getByText("First note")).toBeVisible();

    goToRun("run 2");
    expect(screen.queryByText("First note")).not.toBeInTheDocument();
    expect(screen.getByText("Second note")).toBeVisible();

    goToRun("run 1");
    expect(screen.queryByText("Second note")).not.toBeInTheDocument();
    expect(screen.getByText("First note")).toBeVisible();
  });

  it("keeps an unsaved draft when the same run is refreshed, and drops it when switching runs", async () => {
    const first = { ...baseDagRun, note: null };
    const second = { ...unnotedRun, note: "Second note" };
    const refresh = renderRunSwitcher([first, second]);

    fireEvent.click(placeholder());
    fireEvent.change(await screen.findByTestId("markdown-input"), { target: { value: "Draft" } });

    // A background refetch hands back a new object for the same run, possibly with a newer saved note.
    refresh([{ ...first, note: "Saved elsewhere" }, second]);
    expect(screen.getByTestId("markdown-input")).toHaveValue("Draft");

    goToRun("run 2");
    expect(screen.queryByTestId("markdown-input")).not.toBeInTheDocument();
    expect(screen.getByText("Second note")).toBeVisible();
  });
});
