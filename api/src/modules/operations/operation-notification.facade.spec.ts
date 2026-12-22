import { Test, TestingModule } from "@nestjs/testing";
import { getQueueToken } from "@nestjs/bullmq";
import { OperationNotificationService } from "./operation-notification.facade";
import { QUEUE_NAMES } from "@/infra/queue/queue.constants";

describe("OperationNotificationService (queue facade)", () => {
    let service: OperationNotificationService;
    let add: jest.Mock;

    beforeEach(async () => {
        add = jest.fn().mockResolvedValue({ id: "job-1" });

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                OperationNotificationService,
                { provide: getQueueToken(QUEUE_NAMES.operationNotification), useValue: { add } },
            ],
        }).compile();

        service = module.get(OperationNotificationService);
    });

    it("enqueues a new payment request instead of sending it inline", async () => {
        const data = {
            requestNo: "VE/HAL/2627/PR1",
            amount: 1000,
            partyName: "Acme",
            portalLink: null,
            requestedBy: 7,
            category: "po",
        };

        await service.notifyNewPaymentRequest(data);

        expect(add).toHaveBeenCalledTimes(1);
        expect(add).toHaveBeenCalledWith("notifyNewPaymentRequest", {
            method: "notifyNewPaymentRequest",
            args: [data],
        });
    });

    it("enqueues payment done notifications with the caller arguments intact", async () => {
        const data = {
            requestNo: "VE/HAL/2627/PR2",
            amount: 2500,
            partyName: "Acme",
            portalLink: null,
            utrNumber: "UTR123",
            requestedBy: 7,
            category: "vwo",
        };

        await service.notifyPaymentDone(data);

        expect(add).toHaveBeenCalledWith("notifyPaymentDone", {
            method: "notifyPaymentDone",
            args: [data],
        });
    });

    it("swallows enqueue failures so the business action still succeeds", async () => {
        add.mockRejectedValueOnce(new Error("redis down"));

        await expect(
            service.notifyRejection({
                requestNo: "VE/HAL/2627/PR3",
                amount: 10,
                partyName: null,
                portalLink: null,
                rejectionReason: "Duplicate",
                requestedBy: 7,
                category: "po",
            })
        ).resolves.toBeUndefined();
    });
});
