import { lazy } from "react";
import { Routes, Route } from "react-router-dom";
import { RouteWrapper } from "../components/RouteWrapper";
import { paths } from "../paths";

// ==================== LAZY IMPORTS ====================
// Users
const Master_User_List = lazy(() => import("@/modules/master/user/UserListPage"));
const Master_User_Create = lazy(() => import("@/modules/master/user/UserCreatePage"));
const Master_User_Edit = lazy(() => import("@/modules/master/user/UserEditPage"));
const Master_User_Permissions = lazy(() => import("@/modules/master/user/UserPermissionsPage"));
const Master_User_Bulk_Permissions = lazy(() => import("@/modules/master/user/BulkAssignPermissionsPage"));
const Master_User_View = lazy(() => import("@/modules/master/user/UserViewPage"));

// Statuses
const Master_Status = lazy(() => import("@/modules/master/status"));
const Master_Status_Create = lazy(() => import("@/modules/master/status/create"));
const Master_Status_Edit = lazy(() => import("@/modules/master/status/edit"));

// Organizations
const Master_Organization = lazy(() => import("@/modules/master/organization"));
const Master_Organization_Create = lazy(() => import("@/modules/master/organization/create"));
const Master_Organization_Edit = lazy(() => import("@/modules/master/organization/edit"));

// Items
const Master_Item = lazy(() => import("@/modules/master/item"));
const Master_Item_Create = lazy(() => import("@/modules/master/item/create"));
const Master_Item_Edit = lazy(() => import("@/modules/master/item/edit"));

// New shared Item Master
const Master_InventoryItem_List = lazy(() => import("@/modules/accounts/inventory-items/InventoryItemListPage"));
const Master_InventoryItem_Create = lazy(() => import("@/modules/accounts/inventory-items/InventoryItemCreatePage"));
const Master_InventoryItem_Edit = lazy(() => import("@/modules/accounts/inventory-items/InventoryItemEditPage"));
const Master_InventoryItem_Catalog = lazy(() => import("@/modules/accounts/inventory-items/ItemCatalogManagePage"));

// Websites
const Master_Website = lazy(() => import("@/modules/master/website"));
const Master_Website_Create = lazy(() => import("@/modules/master/website/create"));
const Master_Website_Edit = lazy(() => import("@/modules/master/website/edit"));

// Locations
const Master_Location = lazy(() => import("@/modules/master/location"));
const Master_Location_Create = lazy(() => import("@/modules/master/location/create"));
const Master_Location_Edit = lazy(() => import("@/modules/master/location/edit"));

// Document Submitted
const Master_DocumentSubmitted = lazy(() => import("@/modules/master/document-submitted"));
const Master_DocumentSubmitted_Create = lazy(() => import("@/modules/master/document-submitted/create"));
const Master_DocumentSubmitted_Edit = lazy(() => import("@/modules/master/document-submitted/edit"));

// Imprest Categories
const Master_ImprestCategory = lazy(() => import("@/modules/master/imprest-category"));
const Master_ImprestCategory_Create = lazy(() => import("@/modules/master/imprest-category/create"));
const Master_ImprestCategory_Edit = lazy(() => import("@/modules/master/imprest-category/edit"));

// Document Type
const Master_DocumentType = lazy(() => import("@/modules/master/document-type"));
const Master_DocumentType_Create = lazy(() => import("@/modules/master/document-type/create"));
const Master_DocumentType_Edit = lazy(() => import("@/modules/master/document-type/edit"));

// Financial Years
const Master_FinancialYear = lazy(() => import("@/modules/master/financial-year"));
const Master_FinancialYear_Create = lazy(() => import("@/modules/master/financial-year/create"));
const Master_FinancialYear_Edit = lazy(() => import("@/modules/master/financial-year/edit"));

// Followup Categories
const Master_FollowupCategory = lazy(() => import("@/modules/master/followup-category"));
const Master_FollowupCategory_Create = lazy(() => import("@/modules/master/followup-category/create"));
const Master_FollowupCategory_Edit = lazy(() => import("@/modules/master/followup-category/edit"));

// EMD Responsibilities
const Master_EMDResponsibility = lazy(() => import("@/modules/master/emd-responsibility"));
const Master_EMDResponsibility_Create = lazy(() => import("@/modules/master/emd-responsibility/create"));
const Master_EMDResponsibility_Edit = lazy(() => import("@/modules/master/emd-responsibility/edit"));

// Roles
const Master_Role = lazy(() => import("@/modules/master/role"));

// Permissions
const Master_Permissions = lazy(() => import("@/modules/master/permissions"));

// Industries
const Master_Industry = lazy(() => import("@/modules/master/industry"));
const Master_Industry_Create = lazy(() => import("@/modules/master/industry/create"));
const Master_Industry_Edit = lazy(() => import("@/modules/master/industry/edit"));

// TQ Types
const Master_TqType = lazy(() => import("@/modules/master/tq-type"));
const Master_TqType_Create = lazy(() => import("@/modules/master/tq-type/create"));
const Master_TqType_Edit = lazy(() => import("@/modules/master/tq-type/edit"));

// Loan Parties
const Master_LoanParty = lazy(() => import("@/modules/master/loan-party"));
const Master_LoanParty_Create = lazy(() => import("@/modules/master/loan-party/create"));
const Master_LoanParty_Edit = lazy(() => import("@/modules/master/loan-party/edit"));

// Projects
// const Master_Project = lazy(() => import("@/modules/shared/master-project"));
// const Master_Project_Create = lazy(() => import("@/modules/shared/master-project/create"));
// const Master_Project_Edit = lazy(() => import("@/modules/shared/master-project/edit"));

// States
const Master_State = lazy(() => import("@/modules/master/state"));
const Master_State_Create = lazy(() => import("@/modules/master/state/create"));
const Master_State_Edit = lazy(() => import("@/modules/master/state/edit"));

// Teams
const Master_Team = lazy(() => import("@/modules/master/team"));

// Lead Types
const Master_LeadType = lazy(() => import("@/modules/master/lead-type"));
const Master_LeadType_Create = lazy(() => import("@/modules/master/lead-type/create"));
const Master_LeadType_Edit = lazy(() => import("@/modules/master/lead-type/edit"));

// Vendors (Unified)
const Master_Vendors = lazy(() => import("@/modules/master/vendor-master/VendorListPage"));
const Master_Vendors_Create = lazy(() => import("@/modules/master/vendor-master/VendorCreatePage"));
const Master_Vendors_Merge = lazy(() => import("@/modules/master/vendor-master/VendorMergePage"));
const Master_Vendors_Edit = lazy(() => import("@/modules/master/vendor-master/VendorEditPage"));
const Master_Vendors_View = lazy(() => import("@/modules/master/vendor-master/VendorViewPage"));

//Circulars
const Master_Circular = lazy(() => import("@/modules/master/circulars/CircularDashboardSection"))

// ==================== ROUTES ====================
export default function MasterRoutes() {
    return (
        <Routes>
            {/* Users */}
            <Route path="users">
                <Route
                    index
                    element={
                        <RouteWrapper permission={{ module: "master.users", action: "read" }}>
                            <Master_User_List />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper permission={{ module: "master.users", action: "create" }}>
                            <Master_User_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="bulk-permissions"
                    element={
                        <RouteWrapper permission={{ module: "master.users", action: "update" }}>
                            <Master_User_Bulk_Permissions />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper permission={{ module: "master.users", action: "update" }}>
                            <Master_User_Edit />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/permissions"
                    element={
                        <RouteWrapper permission={{ module: "master.users", action: "update" }}>
                            <Master_User_Permissions />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id"
                    element={
                        <RouteWrapper permission={{ module: "master.users", action: "read" }}>
                            <Master_User_View />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Statuses */}
            <Route path="statuses">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_Status />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.statuses}>
                            <Master_Status_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.statuses}>
                            <Master_Status_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Organizations */}
            <Route path="organizations">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_Organization />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.organizations}>
                            <Master_Organization_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.organizations}>
                            <Master_Organization_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            

            {/* Items */}
            <Route path="items">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_Item />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.items}>
                            <Master_Item_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.items}>
                            <Master_Item_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Item Master */}
            <Route path="item-master">
                <Route
                    index
                    element={
                        <RouteWrapper permission={{ module: "master.item-master", action: "read" }}>
                            <Master_InventoryItem_List team="master" />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="new"
                    element={
                        <RouteWrapper permission={{ module: "master.item-master", action: "create" }}>
                            <Master_InventoryItem_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="catalog"
                    element={
                        <RouteWrapper permission={{ module: "master.item-master", action: "update" }}>
                            <Master_InventoryItem_Catalog />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper permission={{ module: "master.item-master", action: "update" }}>
                            <Master_InventoryItem_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Websites */}
            <Route path="websites">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_Website />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.websites}>
                            <Master_Website_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.websites}>
                            <Master_Website_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Locations */}
            <Route path="locations">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_Location />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.locations}>
                            <Master_Location_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.locations}>
                            <Master_Location_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Document Submitted */}
            <Route path="document-submitted">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_DocumentSubmitted />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.documentSubmitted}>
                            <Master_DocumentSubmitted_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.documentSubmitted}>
                            <Master_DocumentSubmitted_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Imprest Categories */}
            <Route path="imprest-categories">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_ImprestCategory />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.imprestCategories}>
                            <Master_ImprestCategory_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.imprestCategories}>
                            <Master_ImprestCategory_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Document Type */}
            <Route path="document-type">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_DocumentType />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.documentType}>
                            <Master_DocumentType_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.documentType}>
                            <Master_DocumentType_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Financial Years */}
            <Route path="financial-years">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_FinancialYear />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.financialYears}>
                            <Master_FinancialYear_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.financialYears}>
                            <Master_FinancialYear_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Followup Categories */}
            <Route path="followup-categories">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_FollowupCategory />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.followupCategories}>
                            <Master_FollowupCategory_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.followupCategories}>
                            <Master_FollowupCategory_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* EMD Responsibilities */}
            <Route path="emds-responsibilities">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_EMDResponsibility />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.emdsResponsibilities}>
                            <Master_EMDResponsibility_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.emdsResponsibilities}>
                            <Master_EMDResponsibility_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Roles */}
            <Route
                path="roles"
                element={
                    <RouteWrapper>
                        <Master_Role />
                    </RouteWrapper>
                }
            />

            {/* Permissions */}
            <Route
                path="permissions"
                element={
                    <RouteWrapper>
                        <Master_Permissions />
                    </RouteWrapper>
                }
            />

            {/* Industries */}
            <Route path="industries">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_Industry />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.industries}>
                            <Master_Industry_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.industries}>
                            <Master_Industry_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* TQ Types */}
            <Route path="tq-types">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_TqType />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.tqTypes}>
                            <Master_TqType_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.tqTypes}>
                            <Master_TqType_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Loan Parties */}
            <Route path="loan-parties">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_LoanParty />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.loanParties}>
                            <Master_LoanParty_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.loanParties}>
                            <Master_LoanParty_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Projects */}
            {/* <Route path="projects">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_Project />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper>
                            <Master_Project_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper>
                            <Master_Project_Edit />
                        </RouteWrapper>
                    }
                />
            </Route> */}

            {/* States */}
            <Route path="states">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_State />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.states}>
                            <Master_State_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.states}>
                            <Master_State_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Teams */}
            <Route
                path="teams"
                element={
                    <RouteWrapper>
                        <Master_Team />
                    </RouteWrapper>
                }
            />

            {/* Lead Types */}
            <Route path="lead-types">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_LeadType />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.leadTypes}>
                            <Master_LeadType_Create />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper requireMasterWrite redirectTo={paths.master.leadTypes}>
                            <Master_LeadType_Edit />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Vendors (Unified) */}
            <Route path="vendors">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_Vendors />
                        </RouteWrapper>
                    }
                />
                <Route
                    path="create"
                    element={
                        <RouteWrapper>
                            <Master_Vendors_Create />
                        </RouteWrapper>
                    }
                />
                {/* Static path — declared before :id so "merge" is not parsed as an id */}
                <Route
                    path="merge"
                    element={
                        <RouteWrapper>
                            <Master_Vendors_Merge />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id/edit"
                    element={
                        <RouteWrapper>
                            <Master_Vendors_Edit />
                        </RouteWrapper>
                    }
                />
                <Route
                    path=":id"
                    element={
                        <RouteWrapper permission={{ module: "master.vendors", action: "read" }}>
                            <Master_Vendors_View />
                        </RouteWrapper>
                    }
                />
            </Route>

            {/* Circular (Unified) */}
            <Route path="circular">
                <Route
                    index
                    element={
                        <RouteWrapper>
                            <Master_Circular />
                        </RouteWrapper>
                    }
                />

            </Route>
        </Routes>
    );
}
