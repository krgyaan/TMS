import { themeQuartz } from "ag-grid-community";

// Centralized AG Grid theme for the whole app
export const myAgTheme = themeQuartz
    .withParams(
        {
            accentColor: "#FF6900",
            fontFamily: "inherit",
            foregroundColor: "#181D1F",
            backgroundColor: "#fff",
            headerFontSize: 12,
            dataFontSize: 10
        },
        "light"
    )
    .withParams(
        {
            accentColor: "#FF6900",
            fontFamily: "inherit",
            foregroundColor: "#F5F5F5",
            backgroundColor: "#18181b",
            headerBackgroundColor: "#18181b",
            headerCellHoverBackgroundColor: "rgba(255, 255, 255, 0.06)",
            headerCellMovingBackgroundColor: "rgba(255, 255, 255, 0.08)",
            rowHoverColor: "rgba(255, 255, 255, 0.04)",
            headerFontSize: 12,
            dataFontSize: 10
        },
        "dark"
    );

export default myAgTheme;
