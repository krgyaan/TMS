const inrFormatter = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

export const formatINR = (value: string | number) => {
    const numericValue = Number(value);
    if (isNaN(numericValue)) {
        return "₹0";
    }
    return inrFormatter.format(numericValue);
};

export const numberToWords = (num: number): string => {
    if (num === 0) return "Zero Only";

    const ones = [
        "",
        "One",
        "Two",
        "Three",
        "Four",
        "Five",
        "Six",
        "Seven",
        "Eight",
        "Nine",
        "Ten",
        "Eleven",
        "Twelve",
        "Thirteen",
        "Fourteen",
        "Fifteen",
        "Sixteen",
        "Seventeen",
        "Eighteen",
        "Nineteen",
    ];
    const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

    const convertBelow1000 = (n: number): string => {
        if (n === 0) return "";
        if (n < 20) return ones[n];
        if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : "");
        return ones[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " + convertBelow1000(n % 100) : "");
    };

    const wholePart = Math.floor(num);
    const decimalPart = Math.round((num - wholePart) * 100);

    const crore = Math.floor(wholePart / 10000000);
    const lakh = Math.floor((wholePart % 10000000) / 100000);
    const thousand = Math.floor((wholePart % 100000) / 1000);
    const remainder = wholePart % 1000;

    let result = "";
    if (crore) result += convertBelow1000(crore) + " Crore ";
    if (lakh) result += convertBelow1000(lakh) + " Lakh ";
    if (thousand) result += convertBelow1000(thousand) + " Thousand ";
    if (remainder) result += convertBelow1000(remainder);

    if (decimalPart > 0) {
        result += " and " + convertBelow1000(decimalPart) + " Paise";
    }

    return result.trim() + " Only";
};
