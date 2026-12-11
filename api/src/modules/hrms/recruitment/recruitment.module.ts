import { Module } from "@nestjs/common";
import { OnboardingModule } from "../onboarding/onboarding.module";
import { RecruitmentController } from "./recruitment.controller";
import { RecruitmentService } from "./recruitment.service";

@Module({
    imports: [OnboardingModule],
    controllers: [RecruitmentController],
    providers: [RecruitmentService],
    exports: [RecruitmentService],
})
export class RecruitmentModule {}
