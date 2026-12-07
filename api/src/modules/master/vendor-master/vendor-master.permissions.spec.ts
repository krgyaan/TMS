import { PERMISSIONS_KEY, PERMISSION_MODE_KEY } from "@/modules/auth/guards/permission.guard";
import { VendorMasterController } from "./vendor-master.controller";

const classPermissions = () =>
    Reflect.getMetadata(PERMISSIONS_KEY, VendorMasterController);

const methodPermissions = (controller: Function, method: string) =>
    Reflect.getMetadata(
        PERMISSIONS_KEY,
        controller.prototype[method as keyof typeof controller.prototype]
    );

describe("Vendor Master permission separation", () => {
    it("lets either Settings or Accounts read the vendor API", () => {
        expect(classPermissions()).toEqual([
            { module: "master.vendors", action: "read" },
            { module: "accounts.vendor-master", action: "read" },
            { module: "document-dashboard.vendors", action: "read" },
        ]);
        expect(Reflect.getMetadata(PERMISSION_MODE_KEY, VendorMasterController)).toBe("any");
    });

    it.each([
        ["createOrganization", "create"],
        ["createOrganizationWithRelations", "create"],
        ["updateOrganization", "update"],
        ["updateOrganizationWithRelations", "update"],
        ["createVendor", "create"],
        ["updateVendor", "update"],
        ["deleteVendor", "delete"],
        ["createGst", "create"],
        ["updateGst", "update"],
        ["deleteGst", "delete"],
        ["createAccount", "create"],
        ["updateAccount", "update"],
        ["deleteAccount", "delete"],
        ["updateVendorFile", "update"],
        ["deleteVendorFile", "delete"],
    ])("allows either module to %s (%s)", (method, action) => {
        expect(methodPermissions(VendorMasterController, method)).toEqual([
            { module: "master.vendors", action },
            { module: "accounts.vendor-master", action },
        ]);
    });

    it("also lets the shared directory upload files", () => {
        expect(methodPermissions(VendorMasterController, "createVendorFile")).toEqual([
            { module: "master.vendors", action: "create" },
            { module: "accounts.vendor-master", action: "create" },
            { module: "document-dashboard.vendors", action: "create" },
        ]);
    });
});
