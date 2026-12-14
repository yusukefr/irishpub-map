// 検索・絞り込み・位置情報・カードとピンの共有状態を保証する結合テストです。
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PubExplorer } from "../../apps/web/app/components/pub-explorer";
import type { Pub } from "../../packages/shared/src/pub";
import { maplibreMock, resetMaplibreMock } from "../mocks/maplibre-gl";

const TOKYO_PUB_BUTTON_NAME = /^店舗を選択: Tokyo Sample Pub\b/;
const OSAKA_PUB_BUTTON_NAME = /^店舗を選択: Osaka Sample Pub\b/;
const KYOTO_PUB_BUTTON_NAME = /^店舗を選択: Kyoto Sample Pub\b/;

const pubs: Pub[] = [
  {
    id: "tokyo-sample",
    name: "Tokyo Sample Pub",
    prefecture: "東京都",
    city: "千代田区",
    municipalityCode: "131016",
    address: "東京都千代田区1-1-1",
    latitude: 35.681,
    longitude: 139.767,
    websiteUrl: "https://example.com",
    googleMapsUrl: "https://maps.example.com",
    instagramUrl: null,
    tags: ["guinness", "food"],
    status: "open",
    pubType: "irish",
    pubTypeDisplayName: "Irish Pub",
  },
  {
    id: "osaka-sample",
    name: "Osaka Sample Pub",
    prefecture: "大阪府",
    city: "大阪市",
    municipalityCode: "271004",
    address: "大阪府大阪市1-1-1",
    latitude: 34.693,
    longitude: 135.502,
    websiteUrl: null,
    googleMapsUrl: null,
    instagramUrl: null,
    tags: ["live-music"],
    status: "unknown",
    pubType: "unclassified",
  },
  {
    id: "kyoto-sample",
    name: "Kyoto Sample Pub",
    prefecture: "京都府",
    municipalityCode: "261009",
    address: "京都府京都市1-1-1",
    latitude: 35.011,
    longitude: 135.768,
    websiteUrl: null,
    googleMapsUrl: null,
    instagramUrl: null,
    tags: ["food"],
    status: "closed",
    pubType: "other",
  },
];

describe("shared pub links", () => {
  it.each(["open", "closed"] as const)("opens a shared %s pub in the detail panel", (status) => {
    render(<PubExplorer pubs={[{ ...pubs[0], status }]} initialPubId={pubs[0].id} />);
    expect(screen.getByRole("heading", { name: pubs[0].name, level: 3 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /URLをコピー|共有する/ })).toBeInTheDocument();
  });
  it("ignores nonexistent pub IDs", () => {
    render(<PubExplorer pubs={pubs} initialPubId="missing" />);
    expect(document.querySelector(".pub-detail-view")).toBeNull();
  });
  it.each(["temporarily_closed", "unknown"] as const)("ignores shared %s pub", (status) => {
    render(<PubExplorer pubs={[{ ...pubs[0], status }]} initialPubId={pubs[0].id} />);
    expect(document.querySelector(".pub-detail-view")).toBeNull();
  });
});

const originalGetContext = HTMLCanvasElement.prototype.getContext;
const originalGeolocation = navigator.geolocation;

/** JSDOMにWebGL利用可能なブラウザ環境を再現します。 */
function mockWebglContext() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((contextId: string) => {
    if (contextId === "webgl" || contextId === "experimental-webgl") {
      return {} as never;
    }

    return null;
  });
}

/** テストごとに位置情報APIの成功・失敗条件を差し替えます。 */
function mockGeolocation(geolocation: Partial<Geolocation> | undefined) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: geolocation,
  });
}

/** 初期状態で折りたたまれている詳細条件を開きます。 */
function openDetailedFilters() {
  fireEvent.click(screen.getByRole("button", { name: /条件を指定/ }));
} /** Result count buttonからResults Panelを開きます。 */
function openResults() {
  fireEvent.click(screen.getByRole("button", { name: /件のPubが見つかりました/ }));
}

describe("PubExplorer", () => {
  describe("Desktop pattern", () => {
    let desktop = true;
    let notifyResize: () => void;
    const removeListener = vi.fn();

    beforeEach(() => {
      desktop = true;
      removeListener.mockClear();
      vi.stubGlobal(
        "matchMedia",
        vi.fn((query: string) => ({
          matches: query === "(min-width: 981px)" && desktop,
          addEventListener: (_event: string, listener: () => void) => {
            notifyResize = listener;
          },
          removeEventListener: removeListener,
        })),
      );
    });

    afterEach(() => vi.unstubAllGlobals());

    it("shows results initially without stealing focus or requesting location", () => {
      const getCurrentPosition = vi.fn();
      mockGeolocation({ getCurrentPosition });
      render(<PubExplorer pubs={pubs} />);
      expect(screen.getByRole("complementary", { name: "掲載店舗" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "結果一覧を閉じる" })).not.toHaveFocus();
      expect(getCurrentPosition).not.toHaveBeenCalled();
      expect(maplibreMock.mapConstructor).toHaveBeenCalledOnce();
    });

    it("keeps results beside filters and Escape closes only the filters", () => {
      render(<PubExplorer pubs={pubs} />);
      openDetailedFilters();
      expect(screen.getByRole("complementary", { name: "掲載店舗" })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("region", { name: "地図と条件から探す" })).not.toBeInTheDocument();
      expect(screen.getByRole("complementary", { name: "掲載店舗" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "条件を指定" })).toHaveFocus();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /件のPubが見つかりました/ })).toHaveFocus();
    });

    it("clears both query and detailed conditions from an empty result", () => {
      render(<PubExplorer pubs={pubs} />);
      openDetailedFilters();
      fireEvent.change(screen.getByLabelText("都道府県"), { target: { value: "東京都" } });
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "no matching pub" } });
      fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
      fireEvent.click(screen.getByRole("button", { name: "条件をリセット" }));
      expect(screen.getByRole("searchbox")).toHaveValue("");
      expect(screen.getByRole("searchbox")).toHaveFocus();
      expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
      openDetailedFilters();
      expect(screen.getByLabelText("都道府県")).toHaveValue("");
    });

    it("reacts only to breakpoint changes and preserves explicit dismissal", () => {
      const { unmount } = render(<PubExplorer pubs={pubs} />);
      act(() => {
        desktop = false;
        notifyResize();
      });
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
      act(() => {
        desktop = true;
        notifyResize();
      });
      expect(screen.getByRole("complementary")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "結果一覧を閉じる" }));
      act(() => {
        desktop = false;
        notifyResize();
      });
      act(() => {
        desktop = true;
        notifyResize();
      });
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
      expect(maplibreMock.mapConstructor).toHaveBeenCalledOnce();
      unmount();
      expect(removeListener).toHaveBeenCalledWith("change", expect.any(Function));
    });

    it("reopens results from a marker without recreating the map", () => {
      render(<PubExplorer pubs={pubs} />);
      fireEvent.click(screen.getByRole("button", { name: "結果一覧を閉じる" }));
      const marker = maplibreMock.markerConstructor.mock.calls[0][0].element as HTMLButtonElement;
      fireEvent.click(marker);
      expect(screen.getByRole("complementary")).toBeInTheDocument();
      expect(marker).toHaveAttribute("aria-pressed", "true");
      expect(document.querySelector('article[data-selected="true"]')).toHaveTextContent("Tokyo Sample Pub");
      expect(maplibreMock.mapConstructor).toHaveBeenCalledOnce();
    });

    it("does not overlap filters and explicit results after switching to Mobile", () => {
      render(<PubExplorer pubs={pubs} />);
      fireEvent.click(screen.getByRole("button", { name: "結果一覧を閉じる" }));
      openResults();
      openDetailedFilters();
      expect(screen.getByRole("complementary")).toBeInTheDocument();
      act(() => {
        desktop = false;
        notifyResize();
      });
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
      expect(screen.getByRole("region", { name: "地図と条件から探す" })).toBeInTheDocument();
      openResults();
      expect(screen.getByRole("complementary")).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "地図と条件から探す" })).not.toBeInTheDocument();
    });

    it.each(["ja", "en"] as const)("distinguishes a load failure from an empty search in %s", (locale) => {
      render(<PubExplorer pubs={[]} locale={locale} dataLoadFailed />);
      expect(screen.getByRole("alert")).toHaveTextContent(
        locale === "ja" ? "店舗情報を読み込めませんでした" : "Pub information could not be loaded",
      );
      expect(
        screen.getByRole("button", { name: locale === "ja" ? "店舗情報を再読み込み" : "Reload pub information" }),
      ).toBeInTheDocument();
      expect(maplibreMock.mapConstructor).toHaveBeenCalledOnce();
    });
  });

  beforeEach(() => {
    // テストの既定値をモバイルに固定し、jsdomのビューポートに依存しないようにする。
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    resetMaplibreMock();
    mockWebglContext();
    mockGeolocation(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    mockGeolocation(originalGeolocation);
  });

  it("selects the active PubCard after mobile carousel scrolling stops", async () => {
    render(<PubExplorer pubs={[pubs[0], { ...pubs[1], status: "open" }]} />);

    const sheet = document.querySelector('section[data-state="collapsed"]')!;
    const carousel = screen.getByRole("region", { name: "店舗カード一覧" });
    expect(carousel).toBeInTheDocument();
    expect(carousel.querySelectorAll("article")).toHaveLength(2);
    expect(carousel.querySelector('article[data-selected="true"]')).toBeNull();
    vi.spyOn(carousel, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 190));
    vi.spyOn(carousel.children[0], "getBoundingClientRect").mockReturnValue(new DOMRect(-150, 0, 180, 190));
    vi.spyOn(carousel.children[1], "getBoundingClientRect").mockReturnValue(new DOMRect(50, 0, 180, 190));
    fireEvent.scroll(carousel);
    await waitFor(() => expect(carousel.children[1]).toHaveAttribute("data-selected", "true"));
    await waitFor(() =>
      expect(maplibreMock.markerConstructor.mock.calls[1][0].element).toHaveClass("pub-map-marker-selected"),
    );
    expect(sheet).toHaveAttribute("data-state", "collapsed");

    fireEvent.click(screen.getByRole("button", { name: TOKYO_PUB_BUTTON_NAME }));
    expect(sheet).toHaveAttribute("data-state", "medium");
    expect(carousel).not.toBeVisible();
    expect(screen.getByRole("complementary", { name: "掲載店舗" })).toBeInTheDocument();
  });

  it("keeps a marker selection when it interrupts a pending carousel scroll", async () => {
    render(<PubExplorer pubs={[pubs[0], { ...pubs[1], status: "open" }]} />);

    const carousel = screen.getByRole("region", { name: "店舗カード一覧" });
    vi.spyOn(carousel, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 190));
    vi.spyOn(carousel.children[0], "getBoundingClientRect").mockReturnValue(new DOMRect(-150, 0, 180, 190));
    vi.spyOn(carousel.children[1], "getBoundingClientRect").mockReturnValue(new DOMRect(50, 0, 180, 190));
    Object.defineProperty(carousel, "scrollBy", { configurable: true, value: vi.fn() });
    fireEvent.scroll(carousel);
    fireEvent.click(maplibreMock.markerConstructor.mock.calls[0][0].element as HTMLButtonElement);

    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 150));
    });

    expect(document.querySelector('article[data-density="compact"][data-selected="true"]')).toHaveTextContent(
      "Tokyo Sample Pub",
    );
  });

  it("cancels pending carousel selection when the sheet expands", async () => {
    render(<PubExplorer pubs={[pubs[0], { ...pubs[1], status: "open" }]} />);

    const carousel = screen.getByRole("region", { name: "店舗カード一覧" });
    vi.spyOn(carousel, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 300, 190));
    vi.spyOn(carousel.children[0], "getBoundingClientRect").mockReturnValue(new DOMRect(-150, 0, 180, 190));
    vi.spyOn(carousel.children[1], "getBoundingClientRect").mockReturnValue(new DOMRect(50, 0, 180, 190));
    fireEvent.scroll(carousel);
    fireEvent.keyDown(screen.getByRole("button", { name: /結果パネルの高さを変更/ }), { key: "ArrowUp" });

    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 150));
    });

    expect(document.querySelector('article[data-selected="true"]')).toBeNull();
  });

  it("omits the collapsed carousel for empty results and keeps the empty state reachable", () => {
    render(<PubExplorer pubs={[]} />);
    expect(screen.queryByRole("region", { name: "店舗カード一覧" })).not.toBeInTheDocument();
    openResults();
    expect(screen.getByRole("heading", { name: "該当するPubがありません" })).toBeInTheDocument();
  });

  it("shows a search placeholder without prefecture", () => {
    render(<PubExplorer pubs={pubs} />);

    expect(screen.getByLabelText("店舗を検索")).toHaveAttribute("placeholder", "店舗名、エリア");
  });

  it("keeps detailed filters out of the primary flow and exposes their state", () => {
    render(<PubExplorer pubs={pubs} />);

    const toggle = screen.getByRole("button", { name: "条件を指定" });
    const filterDetails = document.getElementById("pub-filter-options");

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", "pub-filter-options");
    expect(screen.queryByRole("region", { name: "地図と条件から探す" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "都道府県" })).not.toBeInTheDocument();

    openDetailedFilters();
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("pub-filter-options")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "条件パネルを閉じる" })).toHaveFocus();
    fireEvent.change(screen.getByLabelText("都道府県"), { target: { value: "東京都" } });
    expect(screen.getByLabelText("詳細条件1件を適用中")).toHaveTextContent("1");

    fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
    expect(screen.queryByRole("region", { name: "地図と条件から探す" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "都道府県" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("詳細条件1件を適用中")).toBeInTheDocument();
  });

  it("closes the filter panel with Escape and returns focus to its trigger", () => {
    render(<PubExplorer pubs={pubs} />);

    const toggle = screen.getByRole("button", { name: "条件を指定" });
    fireEvent.click(toggle);
    expect(screen.getByRole("region", { name: "地図と条件から探す" })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("region", { name: "地図と条件から探す" })).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
  });

  it("places map search controls before the map in keyboard navigation order", () => {
    render(<PubExplorer pubs={pubs} />);

    const controls = document.querySelector(".map-search-controls")!;
    const map = document.querySelector(".map-canvas")!;
    expect(controls.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps responsive sheets inside the Map App layout", () => {
    render(<PubExplorer pubs={pubs} />);

    openDetailedFilters();
    const filterPanel = document.getElementById("pub-filter-options");
    expect(filterPanel?.closest(".map-layout")).toBe(document.querySelector(".map-layout"));

    fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
    openResults();
    const resultsPanel = screen.getByRole("complementary", { name: "掲載店舗" });
    expect(resultsPanel.closest(".map-layout")).toBe(document.querySelector(".map-layout"));
    expect(resultsPanel.closest(".map-workspace")).not.toBeInTheDocument();
  });

  it("opens and closes results from its trigger and keeps filters mutually exclusive", () => {
    render(<PubExplorer pubs={pubs} />);

    const resultsTrigger = screen.getByRole("button", { name: "1件のPubが見つかりました" });
    expect(resultsTrigger).toHaveAttribute("aria-expanded", "false");
    expect(resultsTrigger).toHaveAttribute("aria-controls", "pub-results-panel");
    expect(screen.queryByRole("complementary", { name: "掲載店舗" })).not.toBeInTheDocument();

    fireEvent.click(resultsTrigger);
    expect(resultsTrigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("complementary", { name: "掲載店舗" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "条件を指定" }));
    expect(screen.getByRole("region", { name: "地図と条件から探す" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "掲載店舗" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /件のPubが見つかりました/ }));
    expect(screen.getByRole("complementary", { name: "掲載店舗" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "結果一覧を閉じる" }));
    expect(screen.queryByRole("complementary", { name: "掲載店舗" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /件のPubが見つかりました/ })).toHaveFocus();
  });

  it("clears detail selection when current location hides the selected pub", async () => {
    const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>((success) => {
      success({
        coords: {
          latitude: 35.011,
          longitude: 135.768,
          accuracy: 20,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      });
    });
    mockGeolocation({ getCurrentPosition });

    render(<PubExplorer pubs={pubs} />);
    openResults();
    fireEvent.click(screen.getByRole("button", { name: "詳細" }));

    expect(screen.getByRole("button", { name: /結果一覧に戻る/ })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "現在地から探す" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "現在地を更新" })).toBeInTheDocument());
    await waitFor(() => expect(screen.queryByRole("button", { name: /結果一覧に戻る/ })).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "該当するPubがありません" })).toBeInTheDocument();
    expect(getCurrentPosition).toHaveBeenCalledOnce();
  });
  it("keeps the mobile sheet collapsed when a marker selects its carousel card", () => {
    render(<PubExplorer pubs={[pubs[0], { ...pubs[1], status: "open" }]} />);
    const handle = screen.getByRole("button", { name: /結果パネルの高さを変更/ });
    expect(handle).toHaveAttribute("aria-expanded", "false");
    const marker = (maplibreMock.markerConstructor.mock.calls[1][0] as { element: HTMLButtonElement }).element;
    fireEvent.click(marker);
    expect(handle).toHaveAccessibleName("結果パネルの高さを変更: 地図を広く表示");
    expect(handle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("complementary", { name: "掲載店舗" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "店舗カード一覧" }).querySelector('article[data-selected="true"]'),
    ).toHaveTextContent("Osaka Sample Pub");
    expect(marker).toHaveAttribute("aria-pressed", "true");
  });

  it("opens details from a collapsed carousel and returns with selection and position preserved", () => {
    render(<PubExplorer pubs={[pubs[0], { ...pubs[1], status: "open" }]} />);
    const handle = screen.getByRole("button", { name: /結果パネルの高さを変更/ });
    const carousel = screen.getByRole("region", { name: "店舗カード一覧" });
    const osakaCard = carousel.querySelectorAll("article")[1];
    const osakaButtons = osakaCard.querySelectorAll("button");

    fireEvent.click(osakaButtons[1]);
    expect(handle).toHaveAccessibleName("結果パネルの高さを変更: 一覧・詳細を広く表示");
    expect(screen.getByRole("heading", { name: "Osaka Sample Pub", level: 3 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /結果一覧に戻る/ }));

    expect(handle).toHaveAccessibleName("結果パネルの高さを変更: 地図を広く表示");
    expect(carousel.querySelector('article[data-selected="true"]')).toHaveTextContent("Osaka Sample Pub");
    expect(screen.queryByRole("complementary", { name: "掲載店舗" })).not.toBeInTheDocument();
  });

  it("restores the existing mobile sheet height when opening details from results", () => {
    render(<PubExplorer pubs={pubs} />);
    const handle = screen.getByRole("button", { name: /結果パネルの高さを変更/ });
    const marker = (maplibreMock.markerConstructor.mock.calls[0][0] as { element: HTMLButtonElement }).element;
    fireEvent.click(marker);
    expect(handle).toHaveAccessibleName("結果パネルの高さを変更: 地図を広く表示");
    openResults();
    expect(handle).toHaveAccessibleName("結果パネルの高さを変更: 一覧と地図を表示");
    fireEvent.click(screen.getByRole("button", { name: "詳細" }));
    expect(handle).toHaveAccessibleName("結果パネルの高さを変更: 一覧・詳細を広く表示");
    fireEvent.click(screen.getByRole("button", { name: /結果一覧に戻る/ }));
    expect(handle).toHaveAccessibleName("結果パネルの高さを変更: 一覧と地図を表示");
    fireEvent.keyDown(handle, { key: "End" });
    fireEvent.click(screen.getByRole("button", { name: "詳細" }));
    fireEvent.click(screen.getByRole("button", { name: /結果一覧に戻る/ }));
    expect(handle).toHaveAccessibleName("結果パネルの高さを変更: 一覧・詳細を広く表示");
    fireEvent.click(screen.getByRole("button", { name: "結果一覧を閉じる" }));
    expect(handle).toHaveAttribute("aria-expanded", "false");
    expect(marker).toHaveAttribute("aria-pressed", "true");
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(screen.getByRole("button", { name: TOKYO_PUB_BUTTON_NAME })).toHaveAttribute("aria-pressed", "true");
    expect(maplibreMock.mapConstructor).toHaveBeenCalledTimes(1);
  });

  it("filters the displayed pubs by pub name", () => {
    render(<PubExplorer pubs={pubs} />);

    fireEvent.change(screen.getByLabelText("店舗を検索"), { target: { value: "tokyo" } });

    openResults();

    expect(screen.getByText("1件のPubが見つかりました")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Osaka Sample Pub" })).not.toBeInTheDocument();
  });

  it("filters the displayed pubs by prefecture and city area", () => {
    render(<PubExplorer pubs={pubs} />);
    const searchInput = screen.getByLabelText("店舗を検索");

    fireEvent.change(searchInput, { target: { value: "東京都" } });
    openResults();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Osaka Sample Pub" })).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "千代田区" } });
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Osaka Sample Pub" })).not.toBeInTheDocument();
  });

  it("does not request geolocation until the visitor selects the current-location action", () => {
    const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>();
    mockGeolocation({ getCurrentPosition });

    render(<PubExplorer pubs={pubs} />);

    expect(
      screen.getByText("現在地に近い掲載エリアへ地図を移動します。位置情報は保存しません。", { exact: false }),
    ).toHaveClass("visually-hidden");
    expect(screen.getByRole("button", { name: "現在地から探す" })).toBeInTheDocument();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("uses the nearest available prefecture only after the current-location action", async () => {
    const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>((success) => {
      success({
        coords: {
          latitude: 35.658,
          longitude: 139.701,
          accuracy: 20,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      });
    });
    mockGeolocation({ getCurrentPosition });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();
    fireEvent.click(screen.getByRole("button", { name: "現在地から探す" }));

    await waitFor(() => expect(screen.getByLabelText("都道府県")).toHaveValue("東京都"));
    expect(getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), {
      enableHighAccuracy: false,
      maximumAge: 300000,
      timeout: 5000,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
    openResults();
    expect(screen.getByText("現在地を取得し、近い掲載エリアを表示しました。")).toBeInTheDocument();
    expect(screen.getByText("1件のPubが見つかりました")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Osaka Sample Pub" })).not.toBeInTheDocument();
    expect(maplibreMock.mapJumpTo).toHaveBeenLastCalledWith({
      center: [139.701, 35.658],
      zoom: 12,
    });
  });

  it("keeps filters available and shows a retry action when location access is denied", () => {
    const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>((_success, error) => {
      error?.({
        code: 1,
        message: "denied",
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      });
    });
    mockGeolocation({ getCurrentPosition });

    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();
    fireEvent.click(screen.getByRole("button", { name: "現在地から探す" }));

    expect(screen.getByLabelText("都道府県")).toHaveValue("");
    expect(screen.getByRole("alert")).toHaveTextContent("位置情報の利用が許可されませんでした。");
    expect(screen.getByRole("button", { name: "現在地を再試行" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("都道府県"), { target: { value: "東京都" } });
    fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
    openResults();
    expect(screen.getByText("1件のPubが見つかりました")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Kyoto Sample Pub" })).not.toBeInTheDocument();
    expect(maplibreMock.mapJumpTo).toHaveBeenLastCalledWith({
      center: [139.767, 35.681],
      zoom: 10,
    });
  });

  it("retries location retrieval after a temporary error", async () => {
    let attempts = 0;
    const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>((success, error) => {
      attempts += 1;
      if (attempts === 1) {
        error?.({ code: 3, message: "timeout", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
        return;
      }

      success({
        coords: {
          latitude: 35.658,
          longitude: 139.701,
          accuracy: 20,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      });
    });
    mockGeolocation({ getCurrentPosition });

    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();
    fireEvent.click(screen.getByRole("button", { name: "現在地から探す" }));

    expect(screen.getByRole("alert")).toHaveTextContent("現在地を取得できませんでした。");
    fireEvent.click(screen.getByRole("button", { name: "現在地を再試行" }));

    await waitFor(() => expect(screen.getByLabelText("都道府県")).toHaveValue("東京都"));
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  });

  it("explains when geolocation is unsupported while leaving filters available", () => {
    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();

    fireEvent.click(screen.getByRole("button", { name: "現在地から探す" }));

    expect(screen.getByText("このブラウザでは位置情報を利用できません。", { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "現在地から探す" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("都道府県"), { target: { value: "東京都" } });
    fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
    openResults();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
  });

  it("shows that no listed pub is available when geolocation succeeds with an empty data set", () => {
    const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>((success) => {
      success({
        coords: {
          latitude: 35.658,
          longitude: 139.701,
          accuracy: 20,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      });
    });
    mockGeolocation({ getCurrentPosition });

    render(<PubExplorer pubs={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "現在地から探す" }));

    expect(screen.getByText("現在地を取得しましたが、現在は掲載店舗がありません。")).toBeInTheDocument();
    expect(screen.queryByText("現在地を取得し、近い掲載エリアを表示しました。")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "現在地を更新" })).toBeInTheDocument();
  });
  it("filters the displayed pubs by selected prefecture", () => {
    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();

    expect(screen.getByRole("option", { name: "すべての都道府県" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("都道府県"), { target: { value: "東京都" } });
    fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
    openResults();

    expect(screen.getByText("1件のPubが見つかりました")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Osaka Sample Pub" })).not.toBeInTheDocument();
    expect(maplibreMock.mapJumpTo).toHaveBeenLastCalledWith({
      center: [139.767, 35.681],
      zoom: 10,
    });
  });

  it("links selected result buttons and map markers in both directions", () => {
    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();
    fireEvent.click(screen.getByRole("checkbox", { name: "閉業した店舗を含める" }));
    openResults();

    const kyotoSelect = screen.getByRole("button", { name: KYOTO_PUB_BUTTON_NAME });
    const kyotoCard = kyotoSelect.closest("article");
    const tokyoMarker = (maplibreMock.markerConstructor.mock.calls[1][0] as { element: HTMLButtonElement }).element;

    expect(kyotoCard).not.toBeNull();
    fireEvent.click(kyotoSelect);

    const kyotoMarker = (maplibreMock.markerConstructor.mock.calls[2][0] as { element: HTMLButtonElement }).element;
    expect(kyotoCard).toHaveAttribute("data-selected", "true");
    expect(kyotoMarker).toHaveClass("pub-map-marker-selected");
    expect(kyotoMarker).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(tokyoMarker);

    expect(screen.getByRole("button", { name: TOKYO_PUB_BUTTON_NAME }).closest("article")).toHaveAttribute(
      "data-selected",
      "true",
    );
    expect(kyotoCard).not.toHaveAttribute("data-selected");
    expect(tokyoMarker).toHaveClass("pub-map-marker-selected");
    expect(tokyoMarker).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the selected pub when a search change leaves it in the results", () => {
    const availablePubs = [pubs[0], { ...pubs[1], status: "open" as const }];
    render(<PubExplorer pubs={availablePubs} />);
    openResults();
    fireEvent.click(screen.getByRole("button", { name: TOKYO_PUB_BUTTON_NAME }));

    fireEvent.change(screen.getByLabelText("店舗を検索"), { target: { value: "Tokyo" } });

    expect(screen.getByRole("button", { name: TOKYO_PUB_BUTTON_NAME }).closest("article")).toHaveAttribute(
      "data-selected",
      "true",
    );
    expect(maplibreMock.markerConstructor.mock.calls[0][0].element).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the selected pub when a detailed filter leaves it in the results", () => {
    const availablePubs = [pubs[0], { ...pubs[1], status: "open" as const }];
    render(<PubExplorer pubs={availablePubs} />);
    openResults();
    fireEvent.click(screen.getByRole("button", { name: TOKYO_PUB_BUTTON_NAME }));

    openDetailedFilters();
    fireEvent.change(screen.getByLabelText("都道府県"), { target: { value: "東京都" } });
    fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
    openResults();

    expect(screen.getByRole("button", { name: TOKYO_PUB_BUTTON_NAME }).closest("article")).toHaveAttribute(
      "data-selected",
      "true",
    );
    expect(maplibreMock.markerConstructor.mock.calls[0][0].element).toHaveAttribute("aria-pressed", "true");
  });

  it("clears the selected pub when filters hide it", async () => {
    render(<PubExplorer pubs={[pubs[0], { ...pubs[1], status: "open" }]} />);
    openResults();
    fireEvent.click(screen.getByRole("button", { name: TOKYO_PUB_BUTTON_NAME }));
    openDetailedFilters();
    fireEvent.change(screen.getByLabelText("都道府県"), { target: { value: "大阪府" } });

    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
    openResults();
    expect(screen.getByRole("button", { name: OSAKA_PUB_BUTTON_NAME }).closest("article")).not.toHaveAttribute(
      "data-selected",
    );

    openDetailedFilters();
    fireEvent.change(screen.getByLabelText("都道府県"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
    openResults();

    expect(screen.getByRole("button", { name: TOKYO_PUB_BUTTON_NAME }).closest("article")).not.toHaveAttribute(
      "data-selected",
    );
  });

  it("filters the displayed pubs by tag", () => {
    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();

    fireEvent.click(screen.getByRole("button", { name: "ギネス" }));
    fireEvent.click(screen.getByRole("button", { name: "条件パネルを閉じる" }));
    openResults();

    expect(screen.getByText("1件のPubが見つかりました")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Kyoto Sample Pub" })).not.toBeInTheDocument();
  });

  it("filters the displayed pubs by every selected tag", () => {
    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();

    fireEvent.click(screen.getByRole("button", { name: "ギネス" }));
    fireEvent.click(screen.getByRole("button", { name: "食事あり" }));

    expect(screen.getByRole("button", { name: "ギネス" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "食事あり" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("1件のPubが見つかりました")).toBeInTheDocument();
    openResults();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
  });

  it("shows open pubs by default and includes closed pubs with a switch", () => {
    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();
    const closedToggle = screen.getByRole("checkbox", { name: "閉業した店舗を含める" });

    expect(closedToggle).not.toBeChecked();
    expect(screen.getByText("1件のPubが見つかりました")).toBeInTheDocument();
    fireEvent.click(closedToggle);
    expect(closedToggle).toBeChecked();
    openResults();

    expect(screen.getByText("2件のPubが見つかりました")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Kyoto Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Osaka Sample Pub" })).not.toBeInTheDocument();
  });

  it("keeps the map instance when tag and status filters change", () => {
    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();

    fireEvent.click(screen.getByRole("button", { name: "ライブ音楽" }));

    expect(maplibreMock.mapConstructor).toHaveBeenCalledTimes(1);
    expect(maplibreMock.mapRemove).not.toHaveBeenCalled();
    expect(maplibreMock.mapJumpTo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("checkbox", { name: "閉業した店舗を含める" }));

    expect(maplibreMock.mapConstructor).toHaveBeenCalledTimes(1);
    expect(maplibreMock.mapRemove).not.toHaveBeenCalled();
    expect(maplibreMock.mapJumpTo).not.toHaveBeenCalled();
  });

  it("combines search, prefecture, tag, and status filters", () => {
    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();

    fireEvent.change(screen.getByLabelText("店舗を検索"), { target: { value: "東京都" } });
    fireEvent.change(screen.getByLabelText("都道府県"), { target: { value: "東京都" } });
    fireEvent.click(screen.getByRole("button", { name: "食事あり" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "閉業した店舗を含める" }));
    openResults();

    expect(screen.getByText("1件のPubが見つかりました")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Kyoto Sample Pub" })).not.toBeInTheDocument();
  });

  it("resets detailed filters without clearing the search query", () => {
    render(<PubExplorer pubs={pubs} />);
    openDetailedFilters();

    fireEvent.change(screen.getByLabelText("店舗を検索"), { target: { value: "Tokyo" } });
    fireEvent.change(screen.getByLabelText("都道府県"), { target: { value: "京都府" } });
    fireEvent.click(screen.getByRole("button", { name: "食事あり" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "閉業した店舗を含める" }));

    fireEvent.click(screen.getByRole("button", { name: "条件をリセット" }));

    expect(screen.getByLabelText("店舗を検索")).toHaveValue("Tokyo");
    expect(screen.getByLabelText("都道府県")).toHaveValue("");
    expect(screen.getByRole("button", { name: "食事あり" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("checkbox", { name: "閉業した店舗を含める" })).not.toBeChecked();
    expect(screen.getByText("1件のPubが見つかりました")).toBeInTheDocument();
    openResults();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Kyoto Sample Pub" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "条件をリセット" })).not.toBeInTheDocument();
  });

  it("clears the search query", () => {
    render(<PubExplorer pubs={pubs} />);

    fireEvent.change(screen.getByLabelText("店舗を検索"), { target: { value: "京都府" } });
    fireEvent.click(screen.getByRole("button", { name: "クリア" }));

    expect(screen.getByText("1件のPubが見つかりました")).toBeInTheDocument();
    openResults();
    expect(screen.getByRole("heading", { name: "Tokyo Sample Pub" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Osaka Sample Pub" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Kyoto Sample Pub" })).not.toBeInTheDocument();
  });
});
