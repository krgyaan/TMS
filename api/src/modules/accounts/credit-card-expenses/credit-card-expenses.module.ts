import { Module } from "@nestjs/common";
import { DatabaseModule } from "@db/database.module";
import { AuthModule } from "@/modules/auth/auth.module";
import { CreditCardExpensesController } from "./credit-card-expenses.controller";
import { CreditCardExpensesService } from "./credit-card-expenses.service";

@Module({
    imports: [DatabaseModule, AuthModule],
    controllers: [CreditCardExpensesController],
    providers: [CreditCardExpensesService],
    exports: [CreditCardExpensesService],
})
export class CreditCardExpensesModule {}
